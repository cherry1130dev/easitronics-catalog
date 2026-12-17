import fs from 'fs';
import path from 'path';
import os from 'os';
import * as XLSX from 'xlsx';
import { Project, ProjectKind } from './types';

import { GOOGLE_SHEET_CSV_URL, GOOGLE_SHEET_VIEW_URL } from './constants';
export { GOOGLE_SHEET_CSV_URL, GOOGLE_SHEET_VIEW_URL };

// Directory and file paths (local dev + /tmp fallback for Vercel/serverless environments)
const DATA_DIR = path.join(process.cwd(), 'data');
const TMP_DATA_DIR = path.join(os.tmpdir(), 'easitronics_data');

const CUSTOM_PROJECTS_FILE = path.join(DATA_DIR, 'custom-projects.json');
const TMP_CUSTOM_PROJECTS_FILE = path.join(TMP_DATA_DIR, 'custom-projects.json');

const OVERRIDES_FILE = path.join(DATA_DIR, 'project-overrides.json');
const TMP_OVERRIDES_FILE = path.join(TMP_DATA_DIR, 'project-overrides.json');

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const TMP_SETTINGS_FILE = path.join(TMP_DATA_DIR, 'settings.json');

const DELETED_PROJECTS_FILE = path.join(DATA_DIR, 'deleted-projects.json');
const TMP_DELETED_PROJECTS_FILE = path.join(TMP_DATA_DIR, 'deleted-projects.json');

const RECENT_ORDER_FILE = path.join(DATA_DIR, 'recent-order.json');
const TMP_RECENT_ORDER_FILE = path.join(TMP_DATA_DIR, 'recent-order.json');

const EXCEL_FILE_PATH = path.join(process.cwd(), 'project_catalog_data.xlsx');
const CSV_FILE_PATH = path.join(process.cwd(), 'project_catalog_data.csv');

// Old Google Form Responses Apps Script webhook ID that caused catalog writes to leak into the Form sheet
const DEPRECATED_FORM_WEBHOOK_ID = 'AKfycbw7gLkL5NEhL2MxPW-4yLKjmQj0xX67ScEHi7SXL4s8H7NNPnCcNo8SBAvTlMSZR0wQyw';

const EXCEL_HEADERS = [
  'Title',
  'Domain',
  'Branch',
  'Type',
  'Price',
  'Description',
  'ImageURL',
  'DemoVideoURL',
  'Tags',
  'Featured',
];

const EXCEL_MAX_CELL_CHARS = 32767;

export interface FetchProjectsResult {
  projects: Project[];
  chronologicalProjects: Project[];
  isFallback: boolean;
  error?: string;
  lastUpdated: string;
  totalFromSheet: number;
  totalCustom: number;
}

export interface ExcelSyncResult {
  csvUpdated: boolean;
  xlsxUpdated: boolean;
  csvError?: string;
  xlsxError?: string;
}

type ProjectOverrideEntry = Partial<Project> & {
  originalTitle?: string;
  originalId?: string;
  knownTitles?: string[];
};

// In-memory runtime cache for serverless resiliency
let cachedResult: FetchProjectsResult | null = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 60 * 1000;

let memoryOverrides: Record<string, ProjectOverrideEntry> = {};
let memoryCustomProjects: Project[] | null = null;
let memorySettings: Record<string, any> = {};
let memoryDeletedProjects: Set<string> = new Set();
let memoryRecentOrder: Record<string, number> = {};

function getFileMtimeMs(filePath: string): number {
  try {
    if (fs.existsSync(filePath)) {
      return fs.statSync(filePath).mtimeMs;
    }
  } catch (_) {}
  return 0;
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    }
  } catch (_) {}
  return null;
}

function writeStoreJson(localPath: string, tmpPath: string, data: unknown): void {
  const serialized = JSON.stringify(data, null, 2);

  try {
    if (!fs.existsSync(TMP_DATA_DIR)) {
      fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
  } catch (_) {}

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(localPath, serialized, 'utf-8');
  } catch (_) {}
}

export function isDeprecatedFormWebhookUrl(url?: string): boolean {
  return Boolean(url && url.includes(DEPRECATED_FORM_WEBHOOK_ID));
}

/**
 * Clean citation artifacts like [cite: 1] or [cite: 2]
 */
function cleanCitations(str: string): string {
  if (!str) return '';
  return str.replace(/\[cite:\s*\d+\]/gi, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Normalize project titles for consistent deduplication and matching across whitespace differences
 */
export function normalizeTitle(str: string): string {
  return cleanCitations(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function parsePrice(value: unknown, fallback = 12000): number {
  const cleaned = String(value ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return fallback;
  const parsed = Math.round(parseFloat(cleaned));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Robust RFC-compliant CSV parser
 */
export function parseCSV(text: string): string[][] {
  const cleanText = (text || '').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = '';
  let insideQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentVal += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      currentRow.push(currentVal.trim());
      currentVal = '';
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentVal.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += char;
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((c) => c.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Get saved project overrides (edits made to existing sheet/catalog titles)
 */
export function getProjectOverrides(): Record<string, ProjectOverrideEntry> {
  const localMtime = getFileMtimeMs(OVERRIDES_FILE);
  const tmpMtime = getFileMtimeMs(TMP_OVERRIDES_FILE);

  const localData = readJsonSafe<Record<string, ProjectOverrideEntry>>(OVERRIDES_FILE);
  const tmpData = readJsonSafe<Record<string, ProjectOverrideEntry>>(TMP_OVERRIDES_FILE);

  const result: Record<string, ProjectOverrideEntry> = { ...memoryOverrides };

  if (tmpMtime > localMtime && tmpData && typeof tmpData === 'object') {
    if (localData && typeof localData === 'object') Object.assign(result, localData);
    Object.assign(result, tmpData);
  } else {
    if (tmpData && typeof tmpData === 'object') Object.assign(result, tmpData);
    if (localData && typeof localData === 'object') Object.assign(result, localData);
  }

  memoryOverrides = { ...result };
  return result;
}

/**
 * Save project overrides locally, in /tmp for Vercel, and in memory
 */
export function saveProjectOverrides(overrides: Record<string, ProjectOverrideEntry>): void {
  memoryOverrides = { ...overrides };
  cachedResult = null;
  writeStoreJson(OVERRIDES_FILE, TMP_OVERRIDES_FILE, overrides);
}

/**
 * Get set of deleted project keys
 */
export function getDeletedProjectKeys(): Set<string> {
  const localMtime = getFileMtimeMs(DELETED_PROJECTS_FILE);
  const tmpMtime = getFileMtimeMs(TMP_DELETED_PROJECTS_FILE);

  const localArr = readJsonSafe<string[]>(DELETED_PROJECTS_FILE);
  const tmpArr = readJsonSafe<string[]>(TMP_DELETED_PROJECTS_FILE);

  const result = new Set<string>(memoryDeletedProjects);
  const preferredArr = tmpMtime > localMtime ? (tmpArr || localArr) : (localArr || tmpArr);

  if (Array.isArray(preferredArr)) {
    preferredArr.forEach((k) => {
      const normalized = String(k).toLowerCase().trim();
      if (normalized) result.add(normalized);
    });
  }

  memoryDeletedProjects = new Set(result);
  return result;
}

/**
 * Persist set of deleted project keys
 */
export function saveDeletedProjectKeys(deletedKeys: Set<string>): void {
  memoryDeletedProjects = new Set(deletedKeys);
  writeStoreJson(DELETED_PROJECTS_FILE, TMP_DELETED_PROJECTS_FILE, Array.from(deletedKeys));
}

/**
 * Get locally saved custom/uploaded projects
 */
export function getCustomProjects(): Project[] {
  if (memoryCustomProjects !== null) {
    return [...memoryCustomProjects];
  }

  const localMtime = getFileMtimeMs(CUSTOM_PROJECTS_FILE);
  const tmpMtime = getFileMtimeMs(TMP_CUSTOM_PROJECTS_FILE);

  const localProjects = readJsonSafe<Project[]>(CUSTOM_PROJECTS_FILE);
  const tmpProjects = readJsonSafe<Project[]>(TMP_CUSTOM_PROJECTS_FILE);

  let projects: Project[] = [];
  if (tmpMtime > localMtime && Array.isArray(tmpProjects)) {
    projects = tmpProjects;
  } else if (Array.isArray(localProjects)) {
    projects = localProjects;
  } else if (Array.isArray(tmpProjects)) {
    projects = tmpProjects;
  }

  memoryCustomProjects = [...projects];
  return projects;
}

/**
 * Save custom projects locally, in /tmp, and in memory
 */
export function saveCustomProjects(projects: Project[]): void {
  memoryCustomProjects = [...projects];
  cachedResult = null;
  writeStoreJson(CUSTOM_PROJECTS_FILE, TMP_CUSTOM_PROJECTS_FILE, projects);
}

export function getRecentOrderMap(): Record<string, number> {
  const localMtime = getFileMtimeMs(RECENT_ORDER_FILE);
  const tmpMtime = getFileMtimeMs(TMP_RECENT_ORDER_FILE);
  const localData = readJsonSafe<Record<string, number>>(RECENT_ORDER_FILE);
  const tmpData = readJsonSafe<Record<string, number>>(TMP_RECENT_ORDER_FILE);

  const result: Record<string, number> = { ...memoryRecentOrder };
  if (tmpMtime > localMtime && tmpData && typeof tmpData === 'object') {
    if (localData && typeof localData === 'object') Object.assign(result, localData);
    Object.assign(result, tmpData);
  } else {
    if (tmpData && typeof tmpData === 'object') Object.assign(result, tmpData);
    if (localData && typeof localData === 'object') Object.assign(result, localData);
  }

  memoryRecentOrder = { ...result };
  return result;
}

function recordRecentTitles(titles: string[]): number[] {
  const map = getRecentOrderMap();
  const currentMax = Object.values(map).reduce((m, v) => (typeof v === 'number' && v > m ? v : m), 0);
  const baseScore = Math.max(Date.now(), currentMax + 1);
  const scores: number[] = [];

  titles.forEach((t, idx) => {
    const score = baseScore + idx;
    scores.push(score);
    const norm = normalizeTitle(t);
    if (norm) {
      map[norm] = score;
    }
  });

  // Keep map compact (most recent 250 entries)
  const sortedEntries = Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 250);
  const trimmed = Object.fromEntries(sortedEntries);
  memoryRecentOrder = { ...trimmed };
  writeStoreJson(RECENT_ORDER_FILE, TMP_RECENT_ORDER_FILE, trimmed);
  return scores;
}

function mapRowsToProjects(
  rows: string[][],
  idPrefix: 'sheet' | 'local',
  overrides: Record<string, ProjectOverrideEntry>
): Project[] {
  if (rows.length < 2) return [];

  const headerRow = rows[0].map((h) => String(h || '').toLowerCase().trim());
  const titleIdx = headerRow.findIndex((h) => h.includes('title'));
  const domainIdx = headerRow.findIndex((h) => h.includes('domain'));
  const branchIdx = headerRow.findIndex((h) => h.includes('branch'));
  const typeIdx = headerRow.findIndex((h) => h.includes('type'));
  const priceIdx = headerRow.findIndex((h) => h.includes('price') || h.includes('cost'));
  const descIdx = headerRow.findIndex((h) => h.includes('desc'));
  const imageIdx = headerRow.findIndex((h) => h.includes('image'));
  const demoIdx = headerRow.findIndex((h) => h.includes('video') || h.includes('demo'));
  const tagsIdx = headerRow.findIndex((h) => h.includes('tag'));
  const featIdx = headerRow.findIndex((h) => h.includes('feat'));

  return rows
    .slice(1)
    .map((row, idx): Project | null => {
      const rawTitle = String(titleIdx >= 0 ? row[titleIdx] : row[0] || '');
      const title = cleanCitations(rawTitle);
      if (!title) return null;

      const domain = String(domainIdx >= 0 ? row[domainIdx] : row[1] || 'Engineering');
      const branch = String(branchIdx >= 0 ? row[branchIdx] : row[2] || 'General');
      const typeStr = String(typeIdx >= 0 ? row[typeIdx] : row[3] || 'Prototype');
      const priceStr = priceIdx >= 0 ? row[priceIdx] : row[4] || '0';
      const rawDesc = String(descIdx >= 0 ? row[descIdx] : row[5] || '');
      const imageUrlRaw = String(imageIdx >= 0 ? row[imageIdx] : row[6] || '');
      const demoVideoUrlRaw = String(demoIdx >= 0 ? row[demoIdx] : row[7] || '');
      const tagsStr = String(tagsIdx >= 0 ? row[tagsIdx] : row[8] || '');
      const featuredStr = String(featIdx >= 0 ? row[featIdx] : row[9] || 'FALSE');

      const description = cleanCitations(rawDesc) || 'No description provided.';
      const cleanedPrice = parsePrice(priceStr, 12000);
      const type: ProjectKind = typeStr.trim().toLowerCase() === 'product' ? 'Product' : 'Prototype';
      const featured = featuredStr.trim().toUpperCase() === 'TRUE';

      const tags = tagsStr
        ? tagsStr
            .split(',')
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean)
        : [];

      const imageUrl =
        imageUrlRaw && !imageUrlRaw.includes('ADD_IMAGE_LINK')
          ? imageUrlRaw.trim()
          : undefined;

      const demoVideoUrl =
        demoVideoUrlRaw && !demoVideoUrlRaw.includes('ADD_VIDEO_LINK')
          ? demoVideoUrlRaw.trim()
          : undefined;

      const id = `${idPrefix}-${idx + 1}`;
      const baseProject: Project = {
        id,
        title,
        domain: domain.trim() || 'IoT',
        branch: branch.trim() || 'ECE',
        type,
        price: cleanedPrice,
        description,
        imageUrl,
        demoVideoUrl,
        tags,
        featured,
        source: 'sheet',
        orderIndex: idx + 1,
      };

      const normTitle = normalizeTitle(title);

      // Prefer exact ID match (verified against knownTitles / originalTitle so sheet row shifts never hijack another row)
      const idOverride = overrides[id] || overrides[id.toLowerCase()];
      let matchedOverride: ProjectOverrideEntry | undefined;

      const matchesKnownTitle = (ov: ProjectOverrideEntry) => {
        if (Array.isArray(ov.knownTitles) && ov.knownTitles.length > 0) {
          return ov.knownTitles.some((kt) => normalizeTitle(kt) === normTitle);
        }
        if (ov.originalTitle) {
          return normalizeTitle(ov.originalTitle) === normTitle;
        }
        return true;
      };

      if (idOverride && matchesKnownTitle(idOverride)) {
        matchedOverride = idOverride;
      } else {
        const titleOverride = overrides[normTitle] || overrides[title];
        // Only fall back to title-keyed override when switching between sheet/local or if it isn't bound to a different sheet row ID
        if (
          titleOverride &&
          (!titleOverride.originalId ||
            titleOverride.originalId === id ||
            idPrefix === 'local' ||
            String(titleOverride.originalId).startsWith('local-'))
        ) {
          matchedOverride = titleOverride;
        }
      }

      if (matchedOverride) {
        const { originalTitle: _ot, originalId: _oi, knownTitles: _kt, ...cleanFields } = matchedOverride;
        return {
          ...baseProject,
          ...cleanFields,
          id,
          source: 'sheet',
          isEdited: true,
          orderIndex: idx + 1,
        };
      }

      return baseProject;
    })
    .filter((p): p is Project => p !== null);
}

/**
 * Fetch projects directly from user's live Google Sheet CSV URL (with local CSV/XLSX fallback)
 */
export async function getProjects(forceRefresh = false): Promise<FetchProjectsResult> {
  const now = Date.now();
  if (!forceRefresh && cachedResult && now - lastCacheTime < CACHE_TTL_MS) {
    return cachedResult;
  }

  const overrides = getProjectOverrides();
  const rawCustomProjects = getCustomProjects();
  let sheetProjects: Project[] = [];
  let isFallback = false;
  let errorMessage: string | undefined;

  try {
    const response = await fetch(GOOGLE_SHEET_CSV_URL, {
      cache: 'no-store',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ProjectCatalog/1.0',
        Accept: 'text/csv, text/plain, */*',
      },
    });

    if (!response.ok) {
      throw new Error(`Google Sheet returned HTTP ${response.status}: ${response.statusText}`);
    }

    const csvText = await response.text();
    const rows = parseCSV(csvText);

    if (rows.length < 2) {
      throw new Error('Google Sheet is empty or lacks data rows');
    }

    sheetProjects = mapRowsToProjects(rows, 'sheet', overrides);
  } catch (err: any) {
    console.error('Error fetching Google Sheet:', err.message || err);
    isFallback = true;
    errorMessage = `Unable to fetch live Google Sheet: ${err.message}. Using unified local Excel dataset.`;

    // Fallback 1: Read unified local Excel sheet (project_catalog_data.xlsx)
    try {
      if (fs.existsSync(EXCEL_FILE_PATH)) {
        const wb = XLSX.readFile(EXCEL_FILE_PATH);
        const firstSheetName = wb.SheetNames[0];
        if (firstSheetName) {
          const sheetRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[firstSheetName], {
            header: 1,
            defval: '',
          });
          const normalizedRows = sheetRows.map((r) => r.map((cell) => String(cell ?? '')));
          if (normalizedRows.length >= 2) {
            sheetProjects = mapRowsToProjects(normalizedRows, 'local', overrides);
          }
        }
      }
    } catch (xlsxErr) {
      console.error('Failed to load fallback XLSX:', xlsxErr);
    }

    // Fallback 2: Read local project_catalog_data.csv if XLSX was unavailable or empty
    if (sheetProjects.length === 0) {
      try {
        if (fs.existsSync(CSV_FILE_PATH)) {
          const localCsv = fs.readFileSync(CSV_FILE_PATH, 'utf-8');
          const rows = parseCSV(localCsv);
          if (rows.length >= 2) {
            sheetProjects = mapRowsToProjects(rows, 'local', overrides);
          }
        }
      } catch (fallbackErr) {
        console.error('Failed to load fallback CSV:', fallbackErr);
      }
    }
  }

  // Filter out deleted projects
  const deletedKeys = getDeletedProjectKeys();
  const isDeleted = (p: { id?: string; title?: string; source?: string }) => {
    const idKey = (p.id || '').toLowerCase().trim();
    const titleKey = normalizeTitle(p.title || '');
    if (idKey && deletedKeys.has(idKey)) return true;
    if (idKey && titleKey && deletedKeys.has(`row:${idKey}:${titleKey}`)) return true;
    // Legacy title-only deletion key support for sheet rows
    if (p.source !== 'custom' && titleKey && deletedKeys.has(titleKey)) return true;
    return false;
  };

  const recentOrderMap = getRecentOrderMap();
  const LEGACY_CUTOFF_MS = 1790000000000;

  sheetProjects = sheetProjects
    .filter((sp) => !isDeleted(sp))
    .map((sp) => {
      const recentScore = recentOrderMap[normalizeTitle(sp.title)];
      return recentScore ? { ...sp, orderIndex: recentScore } : sp;
    });

  // Deduplicate custom projects against live sheet rows AND within custom list using normalized whitespace
  const sheetTitleSet = new Set<string>();
  sheetProjects.forEach((sp) => sheetTitleSet.add(normalizeTitle(sp.title)));

  const seenCustomTitles = new Set<string>();
  const seenCustomIds = new Set<string>();
  const uniqueCustom: Project[] = [];

  for (const cp of rawCustomProjects) {
    const normTitle = normalizeTitle(cp.title);
    if (!normTitle) continue;
    if (isDeleted({ ...cp, source: 'custom' })) continue;
    if (sheetTitleSet.has(normTitle)) continue;
    if (seenCustomIds.has(cp.id) || seenCustomTitles.has(normTitle)) continue;

    seenCustomIds.add(cp.id);
    seenCustomTitles.add(normTitle);
    uniqueCustom.push(cp);
  }

  // Apply ID-only overrides for custom projects and compute last-in-first orderIndex
  const maxBaseSheetIndex = sheetProjects.reduce(
    (max, sp) => (sp.orderIndex && sp.orderIndex < LEGACY_CUTOFF_MS ? Math.max(max, sp.orderIndex) : max),
    sheetProjects.length || 1000
  );

  const customProjects = uniqueCustom.map((cp, cIdx) => {
    const idOverride = overrides[cp.id] || overrides[cp.id.toLowerCase()];
    const cleanOverride = idOverride
      ? (() => {
          const { originalTitle: _ot, originalId: _oi, knownTitles: _kt, ...rest } = idOverride;
          return rest;
        })()
      : null;

    const projectWithOverride: Project = cleanOverride
      ? { ...cp, ...cleanOverride, id: cp.id, source: 'custom', isEdited: true }
      : { ...cp, source: 'custom' };

    const normTitle = normalizeTitle(projectWithOverride.title);
    const recentScore = recentOrderMap[normTitle];
    const idMatch = cp.id.match(/^custom-(\d+)/);
    const idTs = idMatch ? parseInt(idMatch[1], 10) : 0;

    let computedOrder: number;
    if (recentScore) {
      computedOrder = recentScore;
    } else if (cp.orderIndex && cp.orderIndex >= LEGACY_CUTOFF_MS) {
      computedOrder = cp.orderIndex;
    } else if (idTs >= LEGACY_CUTOFF_MS) {
      computedOrder = idTs;
    } else {
      // Legacy Sept 2026 entries sit below newer live sheet additions and newly added titles
      computedOrder = Math.max(1, maxBaseSheetIndex - 20 + (uniqueCustom.length - cIdx));
    }

    return {
      ...projectWithOverride,
      orderIndex: computedOrder,
    };
  });

  // Single unified chronological order for Excel/CSV storage (oldest first, newest appended at the bottom)
  const chronologicalProjects = [...sheetProjects, ...customProjects].sort(
    (a, b) => (a.orderIndex || 0) - (b.orderIndex || 0)
  );

  // Dashboard display order: last-in-first (newly added titles always appear first)
  const allProjects = [...customProjects, ...sheetProjects].sort(
    (a, b) => (b.orderIndex || 0) - (a.orderIndex || 0)
  );

  const result: FetchProjectsResult = {
    projects: allProjects,
    chronologicalProjects,
    isFallback,
    error: errorMessage,
    lastUpdated: new Date().toISOString(),
    totalFromSheet: sheetProjects.length,
    totalCustom: customProjects.length,
  };

  cachedResult = result;
  lastCacheTime = now;
  return result;
}

/**
 * Get configured Project Catalog Google Sheet Webhook URL
 */
export function getGoogleSheetWebhookUrl(): string {
  const envUrl = process.env.GOOGLE_SHEET_WEBHOOK_URL?.trim();
  if (envUrl && !isDeprecatedFormWebhookUrl(envUrl)) {
    return envUrl;
  }

  if (memorySettings.googleSheetWebhookUrl && !isDeprecatedFormWebhookUrl(memorySettings.googleSheetWebhookUrl)) {
    return String(memorySettings.googleSheetWebhookUrl).trim();
  }

  const localData = readJsonSafe<{ googleSheetWebhookUrl?: string; lastUpdated?: string }>(SETTINGS_FILE);
  const tmpData = readJsonSafe<{ googleSheetWebhookUrl?: string; lastUpdated?: string }>(TMP_SETTINGS_FILE);

  const localUrl = localData?.googleSheetWebhookUrl?.trim() || '';
  const tmpUrl = tmpData?.googleSheetWebhookUrl?.trim() || '';

  const validLocalUrl = localUrl && !isDeprecatedFormWebhookUrl(localUrl) ? localUrl : '';
  const validTmpUrl = tmpUrl && !isDeprecatedFormWebhookUrl(tmpUrl) ? tmpUrl : '';

  if (validLocalUrl && validTmpUrl) {
    const localTs = localData?.lastUpdated ? Date.parse(localData.lastUpdated) : 0;
    const tmpTs = tmpData?.lastUpdated ? Date.parse(tmpData.lastUpdated) : 0;
    return tmpTs > localTs ? validTmpUrl : validLocalUrl;
  }

  return validLocalUrl || validTmpUrl || '';
}

/**
 * Save Project Catalog Google Sheet Webhook URL
 */
export function setGoogleSheetWebhookUrl(url: string): void {
  const trimmedUrl = url.trim();
  if (isDeprecatedFormWebhookUrl(trimmedUrl)) {
    throw new Error(
      'This webhook URL belongs to the Google Form Responses sheet and cannot be used for the Project Catalog.'
    );
  }

  const existingLocal = readJsonSafe<Record<string, any>>(SETTINGS_FILE) || {};
  const nextSettings = {
    ...existingLocal,
    googleSheetWebhookUrl: trimmedUrl,
    lastUpdated: new Date().toISOString(),
  };

  memorySettings = { ...nextSettings };
  writeStoreJson(SETTINGS_FILE, TMP_SETTINGS_FILE, nextSettings);
}

/**
 * Export projects to CSV format matching the Google Sheet structure
 */
export function projectsToCSV(projects: Project[]): string {
  const escapeCell = (val: string | number | boolean) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = projects.map((p) => [
    escapeCell(p.title),
    escapeCell(p.domain),
    escapeCell(p.branch),
    escapeCell(p.type),
    escapeCell(p.price),
    escapeCell(p.description),
    escapeCell(p.imageUrl || 'ADD_IMAGE_LINK'),
    escapeCell(p.demoVideoUrl || 'ADD_VIDEO_LINK'),
    escapeCell(p.tags.join(', ')),
    escapeCell(p.featured ? 'TRUE' : 'FALSE'),
  ]);

  return [EXCEL_HEADERS.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

function clampExcelCell(val: string): string {
  return val.length > EXCEL_MAX_CELL_CHARS ? val.slice(0, EXCEL_MAX_CELL_CHARS) : val;
}

/**
 * Generate binary Microsoft Excel (.xlsx) buffer
 */
export function projectsToXLSXBuffer(projects: Project[]): Buffer {
  const excelRows = projects.map((p) => ({
    Title: clampExcelCell(p.title || ''),
    Domain: clampExcelCell(p.domain || ''),
    Branch: clampExcelCell(p.branch || ''),
    Type: p.type || 'Prototype',
    Price: Number.isFinite(p.price) ? p.price : 10000,
    Description: clampExcelCell(p.description || ''),
    ImageURL: clampExcelCell(p.imageUrl || 'ADD_IMAGE_LINK'),
    DemoVideoURL: clampExcelCell(p.demoVideoUrl || 'ADD_VIDEO_LINK'),
    Tags: clampExcelCell(Array.isArray(p.tags) ? p.tags.join(', ') : ''),
    Featured: p.featured ? 'TRUE' : 'FALSE',
  }));

  const worksheet = XLSX.utils.json_to_sheet(excelRows, { header: EXCEL_HEADERS });
  worksheet['!cols'] = [
    { wch: 48 }, // Title
    { wch: 22 }, // Domain
    { wch: 18 }, // Branch
    { wch: 12 }, // Type
    { wch: 10 }, // Price
    { wch: 60 }, // Description
    { wch: 18 }, // ImageURL
    { wch: 22 }, // DemoVideoURL
    { wch: 28 }, // Tags
    { wch: 10 }, // Featured
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Projects');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

/**
 * Automatically updates both CSV and Microsoft Excel (.xlsx) files on disk
 */
export function syncToExcelFiles(projects: Project[]): ExcelSyncResult {
  let csvUpdated = false;
  let xlsxUpdated = false;
  let csvError: string | undefined;
  let xlsxError: string | undefined;

  try {
    const csvContent = projectsToCSV(projects);
    fs.writeFileSync(CSV_FILE_PATH, csvContent, 'utf-8');
    csvUpdated = true;
  } catch (err: any) {
    csvError = err?.code === 'EBUSY'
      ? 'project_catalog_data.csv is open in another program (close it and retry).'
      : err?.message || 'Failed to update CSV file on disk';
    console.error('Failed to update CSV file on disk:', err);
  }

  try {
    const buffer = projectsToXLSXBuffer(projects);
    fs.writeFileSync(EXCEL_FILE_PATH, buffer);
    xlsxUpdated = true;
  } catch (err: any) {
    xlsxError = err?.code === 'EBUSY'
      ? 'project_catalog_data.xlsx is locked (close Microsoft Excel if it is open).'
      : err?.message || 'Failed to update XLSX file on disk';
    console.error('Failed to update XLSX file on disk:', err);
  }

  return { csvUpdated, xlsxUpdated, csvError, xlsxError };
}

async function postWebhookPayload(webhookUrl: string, payload: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });

  let data: any = null;
  try {
    const text = await res.text();
    if (text && text.trim().startsWith('{')) {
      data = JSON.parse(text);
    }
  } catch (_) {}

  const ok = res.ok && data?.status !== 'error';
  return { ok, status: res.status, data };
}

/**
 * Asynchronously posts new project rows to the connected Google Apps Script Webhook
 */
export async function pushToGoogleSheetWebhook(
  projects: Array<Omit<Project, 'id' | 'source'>>
): Promise<{ success: boolean; message: string }> {
  const webhookUrl = getGoogleSheetWebhookUrl();
  if (!webhookUrl) {
    return {
      success: false,
      message: 'Google Sheets Webhook URL not configured. Data saved to local Excel sheet.',
    };
  }

  if (projects.length === 0) {
    return { success: true, message: 'No new projects to push to Google Sheet.' };
  }

  try {
    const payload = projects.map((p) => ({
      title: p.title,
      domain: p.domain,
      branch: p.branch,
      type: p.type,
      price: p.price,
      description: p.description,
      imageUrl: p.imageUrl || 'ADD_IMAGE_LINK',
      demoVideoUrl: p.demoVideoUrl || 'ADD_VIDEO_LINK',
      tags: p.tags,
      featured: p.featured,
    }));

    const res = await postWebhookPayload(webhookUrl, payload);
    if (res.ok) {
      return { success: true, message: `Successfully updated ${projects.length} project(s) in your live Google Sheet!` };
    }
    return {
      success: false,
      message: res.data?.message || `Google Sheet Webhook returned status ${res.status}`,
    };
  } catch (err: any) {
    console.warn('Google Sheet Webhook sync note:', err.message);
    return { success: false, message: `Google Sheet push note: ${err.message}` };
  }
}

/**
 * Push an edited project update to the connected Google Apps Script Webhook
 */
export async function updateGoogleSheetWebhook(
  project: Project,
  originalTitle?: string
): Promise<{ success: boolean; message: string }> {
  const webhookUrl = getGoogleSheetWebhookUrl();
  if (!webhookUrl) {
    return {
      success: false,
      message: 'Google Sheets Webhook URL not configured.',
    };
  }

  try {
    const payload = {
      action: 'update',
      originalTitle: originalTitle || project.title,
      id: project.id,
      project: {
        title: project.title,
        domain: project.domain,
        branch: project.branch,
        type: project.type,
        price: project.price,
        description: project.description,
        imageUrl: project.imageUrl || 'ADD_IMAGE_LINK',
        demoVideoUrl: project.demoVideoUrl || 'ADD_VIDEO_LINK',
        tags: project.tags,
        featured: project.featured,
      },
    };

    const res = await postWebhookPayload(webhookUrl, payload);
    if (res.ok) {
      return { success: true, message: 'Successfully synced edits to live Google Sheet!' };
    }
    return {
      success: false,
      message: res.data?.message || `Google Sheet Webhook returned status ${res.status}`,
    };
  } catch (err: any) {
    console.warn('Google Sheet Webhook sync note:', err.message);
    return { success: false, message: `Google Sheet push note: ${err.message}` };
  }
}

function clearDeletedTitlesForNewProjects(titles: string[]): void {
  const deletedKeys = getDeletedProjectKeys();
  let changed = false;
  for (const title of titles) {
    const norm = normalizeTitle(title);
    if (norm && deletedKeys.has(norm)) {
      deletedKeys.delete(norm);
      changed = true;
    }
  }
  if (changed) {
    saveDeletedProjectKeys(deletedKeys);
  }
}

/**
 * Add a new custom project & automatically update Excel sheet (.xlsx/.csv) and Google Sheet
 */
export async function addProject(newProject: Omit<Project, 'id' | 'source'>): Promise<{
  project: Project;
  excelUpdated: boolean;
  csvUpdated: boolean;
  xlsxUpdated: boolean;
  excelWarning?: string;
  sheetSynced: boolean;
  sheetMessage?: string;
}> {
  const customProjects = getCustomProjects();
  const [orderScore] = recordRecentTitles([newProject.title]);

  const id = `custom-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const createdProject: Project = {
    ...newProject,
    id,
    source: 'custom',
    orderIndex: orderScore,
  };

  clearDeletedTitlesForNewProjects([createdProject.title]);

  customProjects.unshift(createdProject);
  saveCustomProjects(customProjects);
  cachedResult = null;

  let syncRes: ExcelSyncResult = { csvUpdated: false, xlsxUpdated: false };
  try {
    const fullData = await getProjects(true);
    syncRes = syncToExcelFiles(fullData.chronologicalProjects || fullData.projects);
  } catch (_) {}

  const webhookResult = await pushToGoogleSheetWebhook([newProject]);

  return {
    project: createdProject,
    excelUpdated: syncRes.csvUpdated || syncRes.xlsxUpdated,
    csvUpdated: syncRes.csvUpdated,
    xlsxUpdated: syncRes.xlsxUpdated,
    excelWarning: syncRes.xlsxError || syncRes.csvError,
    sheetSynced: webhookResult.success,
    sheetMessage: webhookResult.message,
  };
}

/**
 * Add batch projects (e.g. from CSV/XLSX upload) & automatically update Excel sheet (.xlsx/.csv) and Google Sheet
 */
export async function addProjectsBatch(newProjects: Array<Omit<Project, 'id' | 'source'>>): Promise<{
  added: Project[];
  excelUpdated: boolean;
  csvUpdated: boolean;
  xlsxUpdated: boolean;
  excelWarning?: string;
  sheetSynced: boolean;
  sheetMessage?: string;
}> {
  const customProjects = getCustomProjects();
  const scores = recordRecentTitles(newProjects.map((p) => p.title));
  const baseTs = Date.now();

  const created: Project[] = newProjects.map((p, index) => ({
    ...p,
    id: `custom-${baseTs}-${index}-${Math.random().toString(36).substring(2, 6)}`,
    source: 'custom' as const,
    orderIndex: scores[index] || baseTs + index,
  }));

  clearDeletedTitlesForNewProjects(created.map((p) => p.title));

  // Store newest-first in customProjects, while chronological order uses orderIndex ascending
  const updated = [...[...created].reverse(), ...customProjects];
  saveCustomProjects(updated);
  cachedResult = null;

  let syncRes: ExcelSyncResult = { csvUpdated: false, xlsxUpdated: false };
  try {
    const fullData = await getProjects(true);
    syncRes = syncToExcelFiles(fullData.chronologicalProjects || fullData.projects);
  } catch (_) {}

  const webhookResult = await pushToGoogleSheetWebhook(newProjects);

  return {
    added: created,
    excelUpdated: syncRes.csvUpdated || syncRes.xlsxUpdated,
    csvUpdated: syncRes.csvUpdated,
    xlsxUpdated: syncRes.xlsxUpdated,
    excelWarning: syncRes.xlsxError || syncRes.csvError,
    sheetSynced: webhookResult.success,
    sheetMessage: webhookResult.message,
  };
}

/**
 * Update an existing project (from sheet or custom) and sync changes to Excel files (.xlsx & .csv) and Google Sheet
 */
export async function updateProject(
  updatedData: Partial<Project> & { id: string; originalTitle?: string }
): Promise<{
  project: Project;
  excelUpdated: boolean;
  csvUpdated: boolean;
  xlsxUpdated: boolean;
  excelWarning?: string;
  sheetSynced: boolean;
  sheetMessage?: string;
}> {
  const id = updatedData.id;
  if (!id) {
    throw new Error('Project ID is required to update.');
  }

  const currentResult = await getProjects(false);
  const existing = currentResult.projects.find((p) => p.id === id);
  const origTitle = updatedData.originalTitle || existing?.title || '';
  const isCustom = id.startsWith('custom-') || existing?.source === 'custom';

  const { originalTitle: _dropOrig, ...cleanUpdate } = updatedData;

  const mergedProject: Project = {
    ...(existing || {}),
    ...cleanUpdate,
    id,
    source: isCustom ? 'custom' : 'sheet',
    isEdited: true,
  } as Project;

  const overrides = getProjectOverrides();

  if (isCustom) {
    // Update directly inside custom projects list
    const customProjects = getCustomProjects();
    const index = customProjects.findIndex((p) => p.id === id);
    if (index !== -1) {
      customProjects[index] = { ...customProjects[index], ...mergedProject, id, source: 'custom' };
    } else {
      customProjects.unshift({ ...mergedProject, id, source: 'custom' });
    }
    saveCustomProjects(customProjects);

    // Clean any legacy title-keyed entries for this custom project, and store only under ID for /tmp safety
    for (const key of Object.keys(overrides)) {
      if (overrides[key]?.id === id && key !== id) {
        delete overrides[key];
      }
    }
    overrides[id] = { ...mergedProject, originalId: id };
    saveProjectOverrides(overrides);
  } else {
    // For Google Sheet rows: track all known titles (initial sheet title + subsequent edited titles)
    // so editing the same sheet project multiple times still matches whether or not the live sheet updated.
    const prevEntry = overrides[id] || overrides[id.toLowerCase()];
    const knownTitles = Array.from(
      new Set(
        [
          ...(prevEntry?.knownTitles || []),
          prevEntry?.originalTitle || '',
          origTitle,
          mergedProject.title,
        ]
          .map((t) => normalizeTitle(t))
          .filter(Boolean)
      )
    );

    const entry: ProjectOverrideEntry = {
      ...mergedProject,
      originalId: id,
      originalTitle: prevEntry?.originalTitle || origTitle,
      knownTitles,
    };

    // Remove previous override keys bound to this ID, then re-bind cleanly to ID and all knownTitles
    for (const key of Object.keys(overrides)) {
      if (overrides[key]?.originalId === id && key !== id) {
        delete overrides[key];
      }
    }

    overrides[id] = entry;
    knownTitles.forEach((kt) => {
      if (kt !== normalizeTitle(mergedProject.title)) {
        overrides[kt] = entry;
      }
    });
    saveProjectOverrides(overrides);
  }

  cachedResult = null;

  let syncRes: ExcelSyncResult = { csvUpdated: false, xlsxUpdated: false };
  try {
    const fullData = await getProjects(true);
    syncRes = syncToExcelFiles(fullData.chronologicalProjects || fullData.projects);
  } catch (err) {
    console.warn('Excel files sync error:', err);
  }

  const webhookResult = await updateGoogleSheetWebhook(mergedProject, origTitle);

  return {
    project: mergedProject,
    excelUpdated: syncRes.csvUpdated || syncRes.xlsxUpdated,
    csvUpdated: syncRes.csvUpdated,
    xlsxUpdated: syncRes.xlsxUpdated,
    excelWarning: syncRes.xlsxError || syncRes.csvError,
    sheetSynced: webhookResult.success,
    sheetMessage: webhookResult.message,
  };
}

/**
 * Reset an edited sheet project back to its original sheet values
 */
export async function resetProjectOverride(
  id: string,
  title?: string
): Promise<{ success: boolean; excelUpdated: boolean; csvUpdated: boolean; xlsxUpdated: boolean }> {
  const overrides = getProjectOverrides();
  let deleted = false;

  const normalizedId = id.trim().toLowerCase();
  const normalizedTitle = title ? normalizeTitle(title) : '';

  for (const key of Object.keys(overrides)) {
    const ov = overrides[key];
    const keyLower = key.toLowerCase().trim();
    const matchesId =
      keyLower === normalizedId ||
      (ov?.id && ov.id.toLowerCase().trim() === normalizedId) ||
      (ov?.originalId && ov.originalId.toLowerCase().trim() === normalizedId);

    const matchesTitle =
      !id.startsWith('custom-') &&
      normalizedTitle &&
      (keyLower === normalizedTitle ||
        (ov?.originalTitle && normalizeTitle(ov.originalTitle) === normalizedTitle));

    if (matchesId || matchesTitle) {
      delete overrides[key];
      delete memoryOverrides[key];
      deleted = true;
    }
  }

  if (deleted) {
    saveProjectOverrides(overrides);
    cachedResult = null;
    let syncRes: ExcelSyncResult = { csvUpdated: false, xlsxUpdated: false };
    try {
      const fullData = await getProjects(true);
      syncRes = syncToExcelFiles(fullData.chronologicalProjects || fullData.projects);
    } catch (_) {}
    return {
      success: true,
      excelUpdated: syncRes.csvUpdated || syncRes.xlsxUpdated,
      csvUpdated: syncRes.csvUpdated,
      xlsxUpdated: syncRes.xlsxUpdated,
    };
  }

  return { success: false, excelUpdated: false, csvUpdated: false, xlsxUpdated: false };
}

/**
 * Permanently delete a project from catalog and update Excel/CSV files
 */
export async function deleteProject(
  id: string,
  title?: string
): Promise<{
  success: boolean;
  excelUpdated: boolean;
  csvUpdated: boolean;
  xlsxUpdated: boolean;
  excelWarning?: string;
  message?: string;
}> {
  const normalizedId = id.trim().toLowerCase();
  const normalizedTitle = title ? normalizeTitle(title) : '';
  const isCustom = normalizedId.startsWith('custom-');

  // 1. Add ID (and row-scoped title for sheet rows) to persistent deleted keys
  const deletedKeys = getDeletedProjectKeys();
  if (normalizedId) deletedKeys.add(normalizedId);
  if (!isCustom && normalizedId && normalizedTitle) {
    deletedKeys.add(`row:${normalizedId}:${normalizedTitle}`);
  }
  saveDeletedProjectKeys(deletedKeys);

  // 2. Remove from custom projects if present
  try {
    const customProjects = getCustomProjects();
    const filteredCustom = customProjects.filter((p) => {
      const pId = p.id.toLowerCase().trim();
      if (pId === normalizedId) return false;
      if (isCustom && normalizedTitle && normalizeTitle(p.title) === normalizedTitle) return false;
      return true;
    });
    if (filteredCustom.length !== customProjects.length) {
      saveCustomProjects(filteredCustom);
    }
  } catch (_) {}

  // 3. Remove matching entries from overrides
  try {
    const overrides = getProjectOverrides();
    let overrideChanged = false;
    for (const key of Object.keys(overrides)) {
      const ov = overrides[key];
      const k = key.toLowerCase().trim();
      if (
        k === normalizedId ||
        ov?.id?.toLowerCase().trim() === normalizedId ||
        ov?.originalId?.toLowerCase().trim() === normalizedId
      ) {
        delete overrides[key];
        delete memoryOverrides[key];
        overrideChanged = true;
      }
    }
    if (overrideChanged) {
      saveProjectOverrides(overrides);
    }
  } catch (_) {}

  cachedResult = null;

  // 4. Sync updated catalog to project_catalog_data.xlsx and .csv
  let syncRes: ExcelSyncResult = { csvUpdated: false, xlsxUpdated: false };
  try {
    const remaining = await getProjects(true);
    syncRes = syncToExcelFiles(remaining.chronologicalProjects || remaining.projects);
  } catch (err) {
    console.warn('Excel sync on delete error:', err);
  }

  // 5. Push delete notice to Catalog Google Sheet webhook if configured
  try {
    const webhookUrl = getGoogleSheetWebhookUrl();
    if (webhookUrl && title) {
      postWebhookPayload(webhookUrl, { action: 'delete', id, title }).catch(() => {});
    }
  } catch (_) {}

  return {
    success: true,
    excelUpdated: syncRes.csvUpdated || syncRes.xlsxUpdated,
    csvUpdated: syncRes.csvUpdated,
    xlsxUpdated: syncRes.xlsxUpdated,
    excelWarning: syncRes.xlsxError || syncRes.csvError,
    message: 'Project permanently deleted from catalog & Excel files updated.',
  };
}
