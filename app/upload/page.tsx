'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import {
  ArrowLeft,
  UploadCloud,
  PlusCircle,
  RefreshCw,
  Download,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Table,
  Check,
  Copy,
  FileSpreadsheet,
  Sparkles,
  Pencil,
  Search,
  RotateCcw,
  Trash2,
  X,
  IndianRupee,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  CopyCheck,
  AlertTriangle,
} from 'lucide-react';
import { GOOGLE_SHEET_VIEW_URL } from '@/lib/constants';
import { Project, ProjectKind, parseBranches, parseDomains } from '@/lib/types';
import { analyzeProjectTitles, normalizeCatalogTitle } from '@/lib/titleSimilarity';

const normalizeTitleClient = normalizeCatalogTitle;

const EDIT_PRICE_OPTIONS = [
  { id: 'all', label: 'All Budgets', min: 0, max: 1000000 },
  { id: 'under-5k', label: 'Under ₹5,000', min: 0, max: 5000 },
  { id: 'under-10k', label: 'Under ₹10,000', min: 0, max: 10000 },
  { id: '10k-15k', label: '₹10,000 - ₹15,000', min: 10000, max: 15000 },
  { id: '15k-20k', label: '₹15,000 - ₹20,000', min: 15000, max: 20000 },
  { id: '20k-25k', label: '₹20,000 - ₹25,000', min: 20000, max: 25000 },
  { id: 'above-25k', label: '₹25,000 & Above', min: 25000, max: 1000000 },
];

const BRANCH_OPTIONS = ['ECE', 'CSE', 'EEE', 'Mechanical', 'Civil', 'Medical', 'VLSI', 'Other'];
const DOMAIN_OPTIONS = ['IoT', 'Embedded', 'Robotics', 'Machine Learning', 'Simulation', 'Large AI', 'Other'];

const CATALOG_APPS_SCRIPT_CODE = `// Google Apps Script for EasiCart Project Catalog Auto-Update
function normalizeTitle_(val) {
  return String(val || '').replace(/\\s+/g, ' ').trim().toLowerCase();
}

function doPost(e) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  var data = JSON.parse(e.postData.contents);

  // 1. Handle Updating Existing Project Row
  if (data.action === 'update' && data.project) {
    var p = data.project;
    var targetTitle = normalizeTitle_(data.originalTitle || p.title);
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var titles = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var i = 0; i < titles.length; i++) {
        if (normalizeTitle_(titles[i][0]) === targetTitle) {
          var rowIndex = i + 2;
          sheet.getRange(rowIndex, 1, 1, 10).setValues([[
            p.title || '',
            p.domain || '',
            p.branch || '',
            p.type || '',
            p.price || '',
            p.description || '',
            p.imageUrl || 'ADD_IMAGE_LINK',
            p.demoVideoUrl || 'ADD_VIDEO_LINK',
            Array.isArray(p.tags) ? p.tags.join(', ') : (p.tags || ''),
            p.featured ? 'TRUE' : 'FALSE'
          ]]);
          return ContentService.createTextOutput(JSON.stringify({ status: 'success', action: 'updated', row: rowIndex }))
            .setMimeType(ContentService.MimeType.JSON);
        }
      }
    }
  }

  // 2. Handle Deleting Project Row
  if (data.action === 'delete') {
    var delTitle = normalizeTitle_(data.title);
    var lastRowDel = sheet.getLastRow();
    if (delTitle && lastRowDel > 1) {
      var delTitles = sheet.getRange(2, 1, lastRowDel - 1, 1).getValues();
      for (var j = delTitles.length - 1; j >= 0; j--) {
        if (normalizeTitle_(delTitles[j][0]) === delTitle) {
          sheet.deleteRow(j + 2);
          return ContentService.createTextOutput(JSON.stringify({ status: 'success', action: 'deleted', row: j + 2 }))
            .setMimeType(ContentService.MimeType.JSON);
        }
      }
    }
    return ContentService.createTextOutput(JSON.stringify({ status: 'success', action: 'not_found' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // 3. Handle Appending New Project Rows
  var rows = Array.isArray(data) ? data : (data.projects || [data]);
  var appendedCount = 0;
  rows.forEach(function(p) {
    if (p && p.title) {
      sheet.appendRow([
        p.title || '',
        p.domain || '',
        p.branch || '',
        p.type || '',
        p.price || '',
        p.description || '',
        p.imageUrl || 'ADD_IMAGE_LINK',
        p.demoVideoUrl || 'ADD_VIDEO_LINK',
        Array.isArray(p.tags) ? p.tags.join(', ') : (p.tags || ''),
        p.featured ? 'TRUE' : 'FALSE'
      ]);
      appendedCount++;
    }
  });

  return ContentService.createTextOutput(JSON.stringify({ status: 'success', action: 'appended', count: appendedCount }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

function parseCSVClient(text: string): string[][] {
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

function mapSpreadsheetRowsToProjects(rows: string[][]) {
  if (rows.length < 2) {
    throw new Error('File must have at least one header row and one data row.');
  }

  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase());
  const titleIdx = headers.findIndex((h) => h.includes('title'));
  const domainIdx = headers.findIndex((h) => h.includes('domain'));
  const branchIdx = headers.findIndex((h) => h.includes('branch'));
  const typeIdx = headers.findIndex((h) => h.includes('type'));
  const priceIdx = headers.findIndex((h) => h.includes('price') || h.includes('cost'));
  const descIdx = headers.findIndex((h) => h.includes('desc'));
  const demoIdx = headers.findIndex((h) => h.includes('video') || h.includes('demo'));
  const tagsIdx = headers.findIndex((h) => h.includes('tag'));
  const featIdx = headers.findIndex((h) => h.includes('feat'));

  const parsed: any[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const title = String(titleIdx >= 0 ? cells[titleIdx] : cells[0] || '').trim();
    if (!title) continue;

    const rawPrice = String(priceIdx >= 0 ? cells[priceIdx] : cells[4] || '10000').replace(/[^0-9.]/g, '');
    const price = Math.round(parseFloat(rawPrice)) || 10000;
    const rawType = String(typeIdx >= 0 ? cells[typeIdx] : cells[3] || 'Prototype').trim().toLowerCase();
    const rawDemo = String(demoIdx >= 0 ? cells[demoIdx] : cells[7] || '').trim();
    const rawTags = String(tagsIdx >= 0 ? cells[tagsIdx] : cells[8] || '').trim();
    const rawFeat = String(featIdx >= 0 ? cells[featIdx] : cells[9] || 'FALSE').trim().toUpperCase();

    parsed.push({
      title,
      domain: String(domainIdx >= 0 ? cells[domainIdx] : cells[1] || 'IoT').trim() || 'IoT',
      branch: String(branchIdx >= 0 ? cells[branchIdx] : cells[2] || 'ECE').trim() || 'ECE',
      type: rawType === 'product' ? 'Product' : 'Prototype',
      price,
      description: String(descIdx >= 0 ? cells[descIdx] : cells[5] || '').trim(),
      demoVideoUrl: rawDemo && !rawDemo.includes('ADD_VIDEO_LINK') ? rawDemo : undefined,
      tags: rawTags
        ? rawTags
            .split(/[;,]/)
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean)
        : [],
      featured: rawFeat === 'TRUE' || rawFeat === 'YES' || rawFeat === '1',
    });
  }

  return parsed;
}

export default function UploadPage() {
  const [activeTab, setActiveTab] = useState<'form' | 'csv' | 'edit' | 'sheet'>('form');
  const batchFileInputRef = useRef<HTMLInputElement>(null);

  // Read URL search param for tab
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam && ['form', 'csv', 'edit', 'sheet'].includes(tabParam)) {
        setActiveTab(tabParam as any);
      }
    }
  }, []);

  // Single Project Form State
  const [formData, setFormData] = useState({
    title: '',
    branches: ['ECE'] as string[],
    customBranch: '',
    domains: ['IoT'] as string[],
    customDomain: '',
    type: 'Prototype',
    price: '15000',
    description: '',
    tags: '',
    demoVideoUrl: '',
    featured: false,
  });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Batch CSV / Excel Upload State
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<any[]>([]);
  const [csvUploading, setCsvUploading] = useState(false);
  const [csvSuccess, setCsvSuccess] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  // Sheet & Webhook Sync State
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [isWebhookConfigured, setIsWebhookConfigured] = useState(false);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [webhookSaveMsg, setWebhookSaveMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Existing Titles & Edit State
  const [existingProjects, setExistingProjects] = useState<Project[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [editSearch, setEditSearch] = useState('');
  const [editDomainFilter, setEditDomainFilter] = useState('All');
  const [editBranchFilter, setEditBranchFilter] = useState('All');
  const [editPriceFilter, setEditPriceFilter] = useState('all');
  const [editSortBy, setEditSortBy] = useState<'recent' | 'price-asc' | 'price-desc' | 'title-asc'>('recent');
  const [titleMatchFilter, setTitleMatchFilter] = useState<'all' | 'duplicates' | 'similar'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 20;

  // Editing Project Modal State
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [editFormData, setEditFormData] = useState({
    title: '',
    branches: ['ECE'] as string[],
    customBranch: '',
    domains: ['IoT'] as string[],
    customDomain: '',
    type: 'Prototype' as ProjectKind,
    price: '15000',
    description: '',
    tags: '',
    demoVideoUrl: '',
    featured: false,
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editSuccessMsg, setEditSuccessMsg] = useState<string | null>(null);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Fetch all existing catalog projects
  const loadExistingProjects = async (force = false) => {
    try {
      setLoadingExisting(true);
      const url = force ? '/api/projects?refresh=true' : '/api/projects';
      const res = await fetch(url);
      const data = await res.json();
      if (data.projects) {
        let projects: Project[] = data.projects;
        let delSet = new Set<string>();

        // Filter out client-side deleted projects
        try {
          const storedDel = localStorage.getItem('easitronics_deleted_projects');
          if (storedDel) {
            const delArr: string[] = JSON.parse(storedDel);
            delSet = new Set(delArr.map((k) => String(k).toLowerCase().trim()));
            projects = projects.filter((p) => {
              const idKey = p.id.toLowerCase();
              const titleKey = normalizeTitleClient(p.title);
              if (delSet.has(idKey)) return false;
              if (delSet.has(`row:${idKey}:${titleKey}`)) return false;
              if (p.source !== 'custom' && delSet.has(titleKey)) return false;
              return true;
            });
          }
        } catch (_) {}

        // Merge client-side localStorage overrides safely (only matching ID + verified knownTitles/originalTitle)
        try {
          const stored = localStorage.getItem('easitronics_project_overrides');
          if (stored) {
            const overridesObj = JSON.parse(stored);
            projects = projects.map((p) => {
              const override = overridesObj[p.id];
              if (!override) return p;

              const normPTitle = normalizeTitleClient(p.title);
              const matchesKnown = Array.isArray(override.knownTitles) && override.knownTitles.length > 0
                ? override.knownTitles.some((kt: string) => normalizeTitleClient(kt) === normPTitle)
                : !override.originalTitle || normalizeTitleClient(override.originalTitle) === normPTitle;

              if (matchesKnown) {
                const { originalTitle: _ot, originalId: _oi, knownTitles: _kt, ...clean } = override;
                return { ...p, ...clean, id: p.id, source: p.source, isEdited: true };
              }
              return p;
            });
          }
        } catch (_) {}

        // Merge client-side localStorage custom projects (respecting deletions)
        try {
          const storedCustom = localStorage.getItem('easitronics_custom_projects');
          if (storedCustom) {
            const customArr: Project[] = JSON.parse(storedCustom);
            const existingIds = new Set(projects.map((p) => p.id));
            const existingTitles = new Set(projects.map((p) => normalizeTitleClient(p.title)));
            const maxExistingOrder = projects.reduce((m, p) => Math.max(m, p.orderIndex || 0), 0);
            const missingCustom = customArr
              .filter(
                (cp) =>
                  cp &&
                  cp.title &&
                  !delSet.has(cp.id.toLowerCase()) &&
                  !existingIds.has(cp.id) &&
                  !existingTitles.has(normalizeTitleClient(cp.title))
              )
              .map((cp, idx, arr) => ({
                ...cp,
                orderIndex: cp.orderIndex || maxExistingOrder + (arr.length - idx),
              }));
            projects = [...missingCustom, ...projects];
          }
        } catch (_) {}

        projects.sort((a, b) => (b.orderIndex || 0) - (a.orderIndex || 0));
        setExistingProjects(projects);
      }
    } catch (err) {
      console.error('Failed to load existing projects:', err);
    } finally {
      setLoadingExisting(false);
    }
  };

  useEffect(() => {
    loadExistingProjects();
  }, []);

  useEffect(() => {
    if (activeTab === 'edit') {
      loadExistingProjects();
    }
  }, [activeTab]);

  const handleOpenEdit = (project: Project) => {
    setEditingProject(project);
    setEditSuccessMsg(null);
    setEditErrorMsg(null);

    // Parse existing branches into selected options
    const parsedB = parseBranches(project.branch);
    const standardB = BRANCH_OPTIONS.filter((b) => b !== 'Other');
    const selectedB: string[] = [];
    const customBranches: string[] = [];
    parsedB.forEach((b) => {
      const match = standardB.find((sb) => sb.toLowerCase() === b.toLowerCase());
      if (match) {
        selectedB.push(match);
      } else {
        selectedB.push('Other');
        customBranches.push(b);
      }
    });
    if (selectedB.length === 0) selectedB.push('ECE');

    // Parse existing domains into selected options
    const parsedD = parseDomains(project.domain);
    const standardD = DOMAIN_OPTIONS.filter((d) => d !== 'Other');
    const selectedD: string[] = [];
    const customDomains: string[] = [];
    parsedD.forEach((d) => {
      const match = standardD.find((sd) => sd.toLowerCase() === d.toLowerCase());
      if (match) {
        selectedD.push(match);
      } else {
        selectedD.push('Other');
        customDomains.push(d);
      }
    });
    if (selectedD.length === 0) selectedD.push('IoT');

    setEditFormData({
      title: project.title,
      branches: Array.from(new Set(selectedB)),
      customBranch: customBranches.join(', '),
      domains: Array.from(new Set(selectedD)),
      customDomain: customDomains.join(', '),
      type: project.type,
      price: String(project.price),
      description: project.description,
      tags: project.tags.join(', '),
      demoVideoUrl: project.demoVideoUrl || '',
      featured: Boolean(project.featured),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProject) return;

    if (!editFormData.title.trim()) {
      setEditErrorMsg('Project title is required.');
      return;
    }

    const activeBranches = editFormData.branches.filter((b) => b !== 'Other');
    if (editFormData.branches.includes('Other') && editFormData.customBranch.trim()) {
      editFormData.customBranch
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => activeBranches.push(s));
    }
    const finalBranches = activeBranches.length > 0 ? Array.from(new Set(activeBranches)).join(', ') : 'ECE';

    const activeDomains = editFormData.domains.filter((d) => d !== 'Other');
    if (editFormData.domains.includes('Other') && editFormData.customDomain.trim()) {
      editFormData.customDomain
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => activeDomains.push(s));
    }
    const finalDomains = activeDomains.length > 0 ? Array.from(new Set(activeDomains)).join(', ') : 'IoT';

    setEditSaving(true);
    setEditSuccessMsg(null);
    setEditErrorMsg(null);

    try {
      const res = await fetch('/api/projects', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingProject.id,
          originalTitle: editingProject.title,
          title: editFormData.title.trim(),
          branch: finalBranches,
          domain: finalDomains,
          type: editFormData.type,
          price: Math.round(parseFloat(editFormData.price.replace(/[^0-9.]/g, ''))) || 10000,
          description: editFormData.description.trim(),
          tags: editFormData.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          demoVideoUrl: editFormData.demoVideoUrl.trim() || undefined,
          featured: editFormData.featured,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update project');
      }

      const updatedProj: Project = { ...data.project, isEdited: true };

      // 1. Immediately update UI state in table
      setExistingProjects((prev) =>
        prev.map((p) => (p.id === editingProject.id ? updatedProj : p))
      );

      // 2. Persist in localStorage scoped strictly by project ID (never by title across unrelated entries)
      try {
        if (editingProject.id.startsWith('custom-')) {
          const storedCustom = localStorage.getItem('easitronics_custom_projects');
          if (storedCustom) {
            const customArr: Project[] = JSON.parse(storedCustom);
            const nextCustom = customArr.map((cp) => (cp.id === editingProject.id ? updatedProj : cp));
            localStorage.setItem('easitronics_custom_projects', JSON.stringify(nextCustom));
          }
        }

        const stored = localStorage.getItem('easitronics_project_overrides');
        const overridesObj = stored ? JSON.parse(stored) : {};
        const prevOv = overridesObj[editingProject.id];
        const knownTitles = Array.from(
          new Set(
            [
              ...(Array.isArray(prevOv?.knownTitles) ? prevOv.knownTitles : []),
              prevOv?.originalTitle || '',
              editingProject.title,
              updatedProj.title,
            ]
              .map((t: string) => normalizeTitleClient(t))
              .filter(Boolean)
          )
        );
        overridesObj[editingProject.id] = {
          ...updatedProj,
          originalTitle: prevOv?.originalTitle || editingProject.title,
          originalId: editingProject.id,
          knownTitles,
        };
        // Clean legacy title keys so they don't overwrite other projects
        if (editingProject.title && overridesObj[editingProject.title]?.id === editingProject.id) {
          delete overridesObj[editingProject.title];
        }
        if (updatedProj.title && overridesObj[updatedProj.title]?.id === editingProject.id) {
          delete overridesObj[updatedProj.title];
        }
        localStorage.setItem('easitronics_project_overrides', JSON.stringify(overridesObj));
      } catch (err) {
        console.warn('LocalStorage save warning:', err);
      }

      let successMsg = `Project "${updatedProj.title}" updated successfully!`;
      if (data.sheetSynced) {
        successMsg += ' Live Google Sheet automatically updated.';
      }
      if (data.xlsxUpdated && data.csvUpdated) {
        successMsg += ' Saved to Excel files (.xlsx & .csv).';
      } else if (data.excelWarning) {
        successMsg += ` Note: ${data.excelWarning}`;
      }

      setEditSuccessMsg(successMsg);
      setEditingProject(null);
    } catch (err: any) {
      setEditErrorMsg(err.message || 'Error updating project');
    } finally {
      setEditSaving(false);
    }
  };

  const handleResetProject = async (id: string, title: string) => {
    if (!confirm(`Reset "${title}" back to original Excel sheet values?`)) {
      return;
    }
    setResettingId(id);
    try {
      const res = await fetch(
        `/api/projects?id=${encodeURIComponent(id)}&title=${encodeURIComponent(title)}&action=reset`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset project');

      try {
        const stored = localStorage.getItem('easitronics_project_overrides');
        if (stored) {
          const overridesObj = JSON.parse(stored);
          delete overridesObj[id];
          delete overridesObj[id.toLowerCase()];
          if (overridesObj[title]?.id === id) delete overridesObj[title];
          localStorage.setItem('easitronics_project_overrides', JSON.stringify(overridesObj));
        }
      } catch (_) {}

      setEditSuccessMsg(data.message || 'Project reset to original values.');
      await loadExistingProjects(true);
    } catch (err: any) {
      setEditErrorMsg(err.message || 'Failed to reset project');
    } finally {
      setResettingId(null);
    }
  };

  const handleDeleteProject = async (id: string, title: string) => {
    if (
      !confirm(
        `Are you sure you want to permanently delete "${title}" from the catalog?\n\nThis will remove the project from the catalog website and update your Excel & CSV files.`
      )
    ) {
      return;
    }
    setDeletingId(id);
    setEditSuccessMsg(null);
    setEditErrorMsg(null);
    try {
      const res = await fetch(
        `/api/projects?id=${encodeURIComponent(id)}&title=${encodeURIComponent(title)}&action=delete`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete project');

      // 1. Remove from local existingProjects list immediately (match exact ID)
      setExistingProjects((prev) => prev.filter((p) => p.id !== id));

      // 2. Clean localStorage custom projects, overrides, and record scoped deleted key
      try {
        const storedCustom = localStorage.getItem('easitronics_custom_projects');
        if (storedCustom) {
          const customArr: Project[] = JSON.parse(storedCustom);
          const filteredCustom = customArr.filter((cp) => cp.id !== id);
          localStorage.setItem('easitronics_custom_projects', JSON.stringify(filteredCustom));
        }

        const stored = localStorage.getItem('easitronics_project_overrides');
        if (stored) {
          const overridesObj = JSON.parse(stored);
          delete overridesObj[id];
          delete overridesObj[id.toLowerCase()];
          if (overridesObj[title]?.id === id) delete overridesObj[title];
          localStorage.setItem('easitronics_project_overrides', JSON.stringify(overridesObj));
        }

        const storedDel = localStorage.getItem('easitronics_deleted_projects');
        const delArr: string[] = storedDel ? JSON.parse(storedDel) : [];
        delArr.push(id.toLowerCase());
        if (!id.startsWith('custom-')) {
          delArr.push(`row:${id.toLowerCase()}:${normalizeTitleClient(title)}`);
        }
        localStorage.setItem('easitronics_deleted_projects', JSON.stringify(Array.from(new Set(delArr))));
      } catch (_) {}

      if (editingProject && editingProject.id === id) {
        setEditingProject(null);
      }

      setEditSuccessMsg(data.message || `Project "${title}" was permanently deleted.`);
    } catch (err: any) {
      setEditErrorMsg(err.message || 'Failed to delete project');
    } finally {
      setDeletingId(null);
    }
  };

  const titleAnalysis = useMemo(() => analyzeProjectTitles(existingProjects), [existingProjects]);

  const filteredExisting = useMemo(() => {
    const selectedBudget = EDIT_PRICE_OPTIONS.find((opt) => opt.id === editPriceFilter);

    const list = existingProjects.filter((p) => {
      if (titleMatchFilter === 'duplicates' && !titleAnalysis.duplicateIds.has(p.id)) {
        return false;
      }
      if (titleMatchFilter === 'similar' && !titleAnalysis.similarIds.has(p.id)) {
        return false;
      }
      if (selectedBudget && selectedBudget.id !== 'all') {
        if (p.price < selectedBudget.min || p.price > selectedBudget.max) return false;
      }
      if (editDomainFilter !== 'All') {
        const pDomains = parseDomains(p.domain).map((d) => d.toLowerCase());
        if (!pDomains.includes(editDomainFilter.toLowerCase())) return false;
      }
      if (editBranchFilter !== 'All') {
        const pBranches = parseBranches(p.branch).map((b) => b.toLowerCase());
        if (!pBranches.includes(editBranchFilter.toLowerCase())) return false;
      }
      if (editSearch.trim()) {
        const q = editSearch.toLowerCase().trim();
        return (
          p.title.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.domain.toLowerCase().includes(q) ||
          p.branch.toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q)
        );
      }
      return true;
    });

    if (titleMatchFilter === 'duplicates') {
      return [...list].sort((a, b) => {
        const na = normalizeTitleClient(a.title);
        const nb = normalizeTitleClient(b.title);
        if (na !== nb) return na.localeCompare(nb);
        return (b.orderIndex || 0) - (a.orderIndex || 0);
      });
    }

    if (titleMatchFilter === 'similar') {
      return [...list].sort((a, b) => {
        const topA = titleAnalysis.similarMatchesById.get(a.id)?.[0];
        const topB = titleAnalysis.similarMatchesById.get(b.id)?.[0];
        const keyA = topA ? [normalizeTitleClient(a.title), normalizeTitleClient(topA.project.title)].sort()[0] : normalizeTitleClient(a.title);
        const keyB = topB ? [normalizeTitleClient(b.title), normalizeTitleClient(topB.project.title)].sort()[0] : normalizeTitleClient(b.title);
        if (keyA !== keyB) return keyA.localeCompare(keyB);
        return (b.orderIndex || 0) - (a.orderIndex || 0);
      });
    }

    return [...list].sort((a, b) => {
      if (editSortBy === 'price-asc') {
        if (a.price !== b.price) return a.price - b.price;
      } else if (editSortBy === 'price-desc') {
        if (a.price !== b.price) return b.price - a.price;
      } else if (editSortBy === 'title-asc') {
        return a.title.localeCompare(b.title);
      }
      return (b.orderIndex || 0) - (a.orderIndex || 0);
    });
  }, [existingProjects, titleMatchFilter, titleAnalysis, editPriceFilter, editDomainFilter, editBranchFilter, editSearch, editSortBy]);

  const totalPages = Math.ceil(filteredExisting.length / pageSize) || 1;

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedProjects = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredExisting.slice(start, start + pageSize);
  }, [filteredExisting, currentPage]);

  // Load existing webhook configuration
  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.googleSheetWebhookUrl) {
          setWebhookUrl(d.googleSheetWebhookUrl);
          setIsWebhookConfigured(true);
        }
      })
      .catch(() => {});
  }, []);

  const syncLocalStorageOnAdded = (addedProjects: Project[]) => {
    if (addedProjects.length === 0) return;

    const nowBase = Date.now();
    const withOrder = addedProjects.map((p, idx) => ({
      ...p,
      orderIndex: p.orderIndex && p.orderIndex > nowBase ? p.orderIndex : nowBase + idx,
    }));

    setExistingProjects((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      const fresh = withOrder.filter((p) => !existingIds.has(p.id));
      return [...fresh, ...prev].sort((a, b) => (b.orderIndex || 0) - (a.orderIndex || 0));
    });

    try {
      const addedNormTitles = new Set(withOrder.map((p) => normalizeTitleClient(p.title)));

      const storedDel = localStorage.getItem('easitronics_deleted_projects');
      if (storedDel) {
        const delArr: string[] = JSON.parse(storedDel);
        const cleanedDel = delArr.filter((k) => !addedNormTitles.has(k.toLowerCase().trim()));
        localStorage.setItem('easitronics_deleted_projects', JSON.stringify(cleanedDel));
      }

      const storedCustom = localStorage.getItem('easitronics_custom_projects');
      const customArr: Project[] = storedCustom ? JSON.parse(storedCustom) : [];
      const existingIds = new Set(customArr.map((p) => p.id));
      const toPrepend = withOrder.filter((p) => !existingIds.has(p.id));
      localStorage.setItem('easitronics_custom_projects', JSON.stringify([...toPrepend, ...customArr]));
    } catch (_) {}
  };

  // Handle Single Project Submission
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSubmitting(true);
    setFormSuccess(null);
    setFormError(null);

    if (!formData.title.trim()) {
      setFormError('Project title is required.');
      setFormSubmitting(false);
      return;
    }

    const activeBranches = formData.branches.filter((b) => b !== 'Other');
    if (formData.branches.includes('Other') && formData.customBranch.trim()) {
      formData.customBranch
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => activeBranches.push(s));
    }
    const finalBranches = activeBranches.length > 0 ? Array.from(new Set(activeBranches)).join(', ') : 'ECE';

    const activeDomains = formData.domains.filter((d) => d !== 'Other');
    if (formData.domains.includes('Other') && formData.customDomain.trim()) {
      formData.customDomain
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => activeDomains.push(s));
    }
    const finalDomains = activeDomains.length > 0 ? Array.from(new Set(activeDomains)).join(', ') : 'IoT';

    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: formData.title.trim(),
          branch: finalBranches,
          domain: finalDomains,
          type: formData.type,
          price: Math.round(parseFloat(formData.price.replace(/[^0-9.]/g, ''))) || 10000,
          description: formData.description.trim(),
          tags: formData.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          demoVideoUrl: formData.demoVideoUrl.trim() || undefined,
          featured: formData.featured,
        }),
      });

      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || 'Failed to add project');
      }

      if (result.project) {
        syncLocalStorageOnAdded([result.project]);
      }

      let successMsg = `Project "${formData.title.trim()}" added to catalog`;
      if (result.xlsxUpdated && result.csvUpdated) {
        successMsg += ' & saved to local Excel sheet (.xlsx & .csv)!';
      } else if (result.excelWarning) {
        successMsg += `! (${result.excelWarning})`;
      } else {
        successMsg += '!';
      }

      if (result.sheetSynced) {
        successMsg += ' Live Catalog Google Sheet automatically updated.';
      } else {
        successMsg += ' (To sync live to your online Catalog Google Sheet, configure the Webhook in the Google Sheet Sync tab).';
      }
      setFormSuccess(successMsg);

      // Reset form
      setFormData({
        title: '',
        branches: ['ECE'],
        customBranch: '',
        domains: ['IoT'],
        customDomain: '',
        type: 'Prototype',
        price: '15000',
        description: '',
        tags: '',
        demoVideoUrl: '',
        featured: false,
      });
    } catch (err: any) {
      setFormError(err.message || 'Error adding project');
    } finally {
      setFormSubmitting(false);
    }
  };

  // Parse CSV or Excel (.xlsx / .xls) client-side for immediate preview
  const handleBatchFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCsvFile(file);
    setCsvSuccess(null);
    setCsvError(null);

    const fileNameLower = file.name.toLowerCase();
    const isExcel = fileNameLower.endsWith('.xlsx') || fileNameLower.endsWith('.xls');

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        let rows: string[][] = [];

        if (isExcel) {
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheet = workbook.SheetNames[0];
          if (!firstSheet) {
            throw new Error('Excel workbook has no sheets.');
          }
          const rawRows = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets[firstSheet], {
            header: 1,
            defval: '',
          });
          rows = rawRows
            .map((r) => r.map((cell) => String(cell ?? '').trim()))
            .filter((r) => r.some((cell) => cell.length > 0));
        } else {
          const text = event.target?.result as string;
          rows = parseCSVClient(text);
        }

        const parsed = mapSpreadsheetRowsToProjects(rows);
        if (parsed.length === 0) {
          throw new Error('No valid project rows with a Title column were found in this file.');
        }
        setParsedRows(parsed);
      } catch (err: any) {
        setCsvError(`Failed to parse file: ${err.message}`);
        setParsedRows([]);
      }
    };

    if (isExcel) {
      reader.readAsArrayBuffer(file);
    } else {
      reader.readAsText(file);
    }
  };

  // Batch import parsed rows
  const handleImportCsv = async () => {
    if (parsedRows.length === 0) return;
    setCsvUploading(true);
    setCsvError(null);
    setCsvSuccess(null);

    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projects: parsedRows }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to import projects');
      }

      if (Array.isArray(data.added)) {
        syncLocalStorageOnAdded(data.added);
      }

      let successMsg = `Successfully imported ${data.added?.length || parsedRows.length} projects`;
      if (data.xlsxUpdated && data.csvUpdated) {
        successMsg += ' & automatically updated Excel sheet (.xlsx & .csv)!';
      } else if (data.excelWarning) {
        successMsg += `! (${data.excelWarning})`;
      } else {
        successMsg += '!';
      }

      if (data.sheetSynced) {
        successMsg += ' Live Catalog Google Sheet automatically updated!';
      }

      setCsvSuccess(successMsg);
      setParsedRows([]);
      setCsvFile(null);
      if (batchFileInputRef.current) {
        batchFileInputRef.current.value = '';
      }
    } catch (err: any) {
      setCsvError(err.message || 'Error uploading projects');
    } finally {
      setCsvUploading(false);
    }
  };

  // Save Google Sheet Webhook URL
  const handleSaveWebhook = async (syncAll = false) => {
    setSavingWebhook(true);
    setWebhookSaveMsg(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl, syncAll }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings');
      setIsWebhookConfigured(Boolean(data.googleSheetWebhookUrl));
      if (syncAll && data.syncResult) {
        setWebhookSaveMsg(data.syncResult.message || 'Synced custom projects to Catalog Google Sheet.');
      } else {
        setWebhookSaveMsg('Catalog Google Sheet Webhook saved! All future uploads will automatically update your Project Catalog Sheet.');
      }
    } catch (err: any) {
      setWebhookSaveMsg(`Error: ${err.message}`);
    } finally {
      setSavingWebhook(false);
    }
  };

  // Copy Google Apps Script code to clipboard (exact match to displayed script)
  const handleCopyScript = () => {
    navigator.clipboard.writeText(CATALOG_APPS_SCRIPT_CODE);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2500);
  };

  // Download Sample CSV Template
  const handleDownloadTemplate = () => {
    const templateContent = [
      'Title,Domain,Branch,Type,Price,Description,ImageURL,DemoVideoURL,Tags,Featured',
      '"Smart Solar Powered Autonomous Dust Suppression System","IoT","Civil","Product","18500","IoT-enabled misting system that monitors PM2.5/PM10.","ADD_IMAGE_LINK","ADD_VIDEO_LINK","Solar, Dust Suppression, Smart City","TRUE"',
      '"Autonomous Pipe Inspection Crawler Robot","Robotics","Mechanical","Product","31000","Compact tracked robotic vehicle for drain inspection.","ADD_IMAGE_LINK","ADD_VIDEO_LINK","Robotics, Inspection, Mechanical","TRUE"',
      '"FPGA Radar Signal Processing Engine","Embedded","ECE","Prototype","14999","Chirp radar detection with hardware FFT acceleration.","ADD_IMAGE_LINK","ADD_VIDEO_LINK","FPGA, Radar, VHDL","FALSE"',
    ].join('\n');

    const blob = new Blob([templateContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'project_catalog_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Download Sample Excel (.xlsx) Template
  const handleDownloadXlsxTemplate = () => {
    const sampleRows = [
      {
        Title: 'Smart Solar Powered Autonomous Dust Suppression System',
        Domain: 'IoT',
        Branch: 'Civil',
        Type: 'Product',
        Price: 18500,
        Description: 'IoT-enabled misting system that monitors PM2.5/PM10.',
        ImageURL: 'ADD_IMAGE_LINK',
        DemoVideoURL: 'ADD_VIDEO_LINK',
        Tags: 'Solar, Dust Suppression, Smart City',
        Featured: 'TRUE',
      },
      {
        Title: 'Autonomous Pipe Inspection Crawler Robot',
        Domain: 'Robotics',
        Branch: 'Mechanical',
        Type: 'Product',
        Price: 31000,
        Description: 'Compact tracked robotic vehicle for drain inspection.',
        ImageURL: 'ADD_IMAGE_LINK',
        DemoVideoURL: 'ADD_VIDEO_LINK',
        Tags: 'Robotics, Inspection, Mechanical',
        Featured: 'TRUE',
      },
      {
        Title: 'FPGA Radar Signal Processing Engine',
        Domain: 'Embedded',
        Branch: 'ECE',
        Type: 'Prototype',
        Price: 14999,
        Description: 'Chirp radar detection with hardware FFT acceleration.',
        ImageURL: 'ADD_IMAGE_LINK',
        DemoVideoURL: 'ADD_VIDEO_LINK',
        Tags: 'FPGA, Radar, VHDL',
        Featured: 'FALSE',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Projects');
    XLSX.writeFile(wb, 'project_catalog_template.xlsx');
  };

  // Sync / Refresh with Google Sheet
  const handleSyncWithSheet = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/projects?refresh=true');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to sync with Google Sheet');
      setSyncMessage(`Synced successfully! Loaded ${data.totalFromSheet || data.projects?.length} projects from Google Sheets.`);
      await loadExistingProjects(true);
    } catch (err: any) {
      setSyncMessage(`Sync failed: ${err.message}`);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#eaeded] text-[#0f1111] py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Back Link */}
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-bold text-[#007185] hover:text-[#c7511f] mb-5 transition-colors group bg-white border border-[#d5d9d9] px-3.5 py-1.5 rounded-lg shadow-xs"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
          <span>Back to EasiCart Catalog</span>
        </Link>

        {/* Page Header */}
        <div className="mb-6 bg-white border border-[#d5d9d9] rounded-2xl p-5 sm:p-6 shadow-sm">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#fef8e7] border border-[#fbd8b5] text-xs text-[#b12704] font-bold mb-2">
            <span>EasiCart Developer Hub (powered by Easitronics)</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#0f1111] tracking-tight mb-1.5">
            Developer Project Catalog Hub
          </h1>
          <p className="text-[#565959] text-xs sm:text-sm max-w-3xl">
            Add new engineering project titles, batch upload Excel (.xlsx) or CSV catalogs, edit existing catalog entries, and synchronize directly with your Excel spreadsheets and Project Catalog Google Sheet.
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 pb-4 mb-6">
          <button
            onClick={() => setActiveTab('form')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs ${
              activeTab === 'form'
                ? 'bg-[#ffd814] text-[#0f1111] border border-[#fcd200]'
                : 'bg-white text-[#565959] hover:text-[#0f1111] border border-[#d5d9d9]'
            }`}
          >
            <PlusCircle className="w-4 h-4" />
            <span>Add Single Project</span>
          </button>

          <button
            onClick={() => setActiveTab('csv')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs ${
              activeTab === 'csv'
                ? 'bg-[#ffd814] text-[#0f1111] border border-[#fcd200]'
                : 'bg-white text-[#565959] hover:text-[#0f1111] border border-[#d5d9d9]'
            }`}
          >
            <UploadCloud className="w-4 h-4" />
            <span>Batch Upload (CSV / Excel)</span>
          </button>

          <button
            onClick={() => setActiveTab('edit')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs ${
              activeTab === 'edit'
                ? 'bg-[#ffd814] text-[#0f1111] border border-[#fcd200]'
                : 'bg-white text-[#565959] hover:text-[#0f1111] border border-[#d5d9d9]'
            }`}
          >
            <Pencil className="w-4 h-4" />
            <span>Edit Catalog Titles</span>
            {existingProjects.length > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 font-mono text-[#0f1111]">
                {existingProjects.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('sheet')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs ${
              activeTab === 'sheet'
                ? 'bg-[#ffd814] text-[#0f1111] border border-[#fcd200]'
                : 'bg-white text-[#565959] hover:text-[#0f1111] border border-[#d5d9d9]'
            }`}
          >
            <Table className="w-4 h-4" />
            <span>Google Sheet Sync & Export</span>
          </button>
        </div>

        {/* TAB 1: Single Project Form */}
        {activeTab === 'form' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-md">
            <h2 className="text-lg font-bold text-white mb-1">Add a New Project</h2>
            <p className="text-xs text-slate-400 mb-6">
              Fill in the project details. Newly added projects appear immediately in the catalog and sync to your local Excel (.xlsx / .csv) and Catalog Google Sheet.
            </p>

            {formSuccess && (
              <div className="flex items-center gap-2 p-3.5 mb-6 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <div className="flex-1">{formSuccess}</div>
                <Link href="/" className="underline font-bold hover:text-white">View in Catalog</Link>
              </div>
            )}

            {formError && (
              <div className="flex items-center gap-2 p-3.5 mb-6 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleFormSubmit} className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Project Title *
                </label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="e.g. IoT-Enabled Smart Substation Monitoring System"
                  className="w-full px-4 py-3 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                />
              </div>

              {/* Branch Multi-Select & Domain Multi-Select */}
              <div className="space-y-4">
                {/* Branch Multi-Select */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Engineering Branch(es) *
                    </label>
                    <span className="text-[11px] text-amber-400 font-semibold">
                      {formData.branches.length} selected
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-2">
                    Select one or multiple branches (e.g. ECE, EEE, Mechanical for interdisciplinary projects)
                  </p>
                  <div className="flex flex-wrap gap-1.5 p-2 bg-slate-950 border border-slate-700 rounded-xl">
                    {BRANCH_OPTIONS.map((b) => {
                      const isSelected = formData.branches.includes(b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setFormData((prev) => {
                              const exists = prev.branches.includes(b);
                              if (exists) {
                                const next = prev.branches.filter((x) => x !== b);
                                return { ...prev, branches: next.length > 0 ? next : [b] };
                              } else {
                                return { ...prev, branches: [...prev.branches, b] };
                              }
                            });
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 active:scale-95 ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950 shadow-sm'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 hover:border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                          <span>{b}</span>
                        </button>
                      );
                    })}
                  </div>
                  {formData.branches.includes('Other') && (
                    <input
                      type="text"
                      value={formData.customBranch}
                      onChange={(e) => setFormData({ ...formData, customBranch: e.target.value })}
                      placeholder="Enter custom branch (e.g. Chemical, Aeronautical)..."
                      className="mt-2 w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:border-amber-400 outline-none"
                    />
                  )}
                </div>

                {/* Domain Multi-Select */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Technology Domain(s) *
                    </label>
                    <span className="text-[11px] text-amber-400 font-semibold">
                      {formData.domains.length} selected
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-2">
                    Select one or multiple domains (e.g. IoT, Embedded, Robotics)
                  </p>
                  <div className="flex flex-wrap gap-1.5 p-2 bg-slate-950 border border-slate-700 rounded-xl">
                    {DOMAIN_OPTIONS.map((d) => {
                      const isSelected = formData.domains.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setFormData((prev) => {
                              const exists = prev.domains.includes(d);
                              if (exists) {
                                const next = prev.domains.filter((x) => x !== d);
                                return { ...prev, domains: next.length > 0 ? next : [d] };
                              } else {
                                return { ...prev, domains: [...prev.domains, d] };
                              }
                            });
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 active:scale-95 ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950 shadow-sm'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 hover:border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                          <span>{d}</span>
                        </button>
                      );
                    })}
                  </div>
                  {formData.domains.includes('Other') && (
                    <input
                      type="text"
                      value={formData.customDomain}
                      onChange={(e) => setFormData({ ...formData, customDomain: e.target.value })}
                      placeholder="Enter custom domain (e.g. Blockchain, Biomedical Signals)..."
                      className="mt-2 w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:border-amber-400 outline-none"
                    />
                  )}
                </div>

                {/* Project Type */}
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Project Delivery Type
                  </label>
                  <select
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm outline-none cursor-pointer focus:border-amber-400"
                  >
                    <option value="Prototype">Prototype</option>
                    <option value="Product">Product</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Estimated Cost / Price (₹)
                  </label>
                  <input
                    type="number"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    placeholder="15000"
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Technology Tags (comma separated)
                  </label>
                  <input
                    type="text"
                    value={formData.tags}
                    onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
                    placeholder="IoT, Sensors, Smart Grid, Power"
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Project Description
                </label>
                <textarea
                  rows={4}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Describe the problem solved, sensors or algorithms used, and expected working prototype output..."
                  className="w-full px-4 py-3 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none resize-y"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Demo Video Link (Optional)
                </label>
                <input
                  type="url"
                  value={formData.demoVideoUrl}
                  onChange={(e) => setFormData({ ...formData, demoVideoUrl: e.target.value })}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full px-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="featured"
                  checked={formData.featured}
                  onChange={(e) => setFormData({ ...formData, featured: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-amber-400 focus:ring-amber-400"
                />
                <label htmlFor="featured" className="text-xs font-semibold text-slate-300 cursor-pointer">
                  Feature this project on top picks
                </label>
              </div>

              <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-sm shadow-md transition-all disabled:opacity-50"
                >
                  {formSubmitting ? 'Adding Project...' : 'Add Project to Catalog'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 2: Batch CSV / Excel (.xlsx) Upload */}
        {activeTab === 'csv' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <div>
                <h2 className="text-lg font-bold text-white mb-1">Batch Upload via Excel (.xlsx) or CSV</h2>
                <p className="text-xs text-slate-400">
                  Upload multiple projects at once using a Microsoft Excel (.xlsx / .xls) or CSV (.csv) spreadsheet.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleDownloadXlsxTemplate}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Download Excel Template (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download CSV Template</span>
                </button>
              </div>
            </div>

            {csvSuccess && (
              <div className="flex items-center gap-2 p-3.5 mb-6 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <div className="flex-1">{csvSuccess}</div>
                <Link href="/" className="underline font-bold hover:text-white">View in Catalog</Link>
              </div>
            )}

            {csvError && (
              <div className="flex items-center gap-2 p-3.5 mb-6 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{csvError}</span>
              </div>
            )}

            {/* File Drop Area */}
            <div className="border-2 border-dashed border-slate-700 hover:border-amber-400/80 rounded-2xl p-8 text-center transition-colors mb-6 bg-slate-950/50">
              <UploadCloud className="w-10 h-10 text-amber-400 mx-auto mb-3" />
              <p className="text-sm font-bold text-white mb-1">Select your Excel (.xlsx / .xls) or CSV file here</p>
              <p className="text-xs text-slate-500 mb-4">
                Supported columns: Title, Domain, Branch, Type, Price, Description, DemoVideoURL, Tags, Featured
              </p>
              <input
                ref={batchFileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                id="batchFileInput"
                onChange={handleBatchFileChange}
                className="hidden"
              />
              <label
                htmlFor="batchFileInput"
                className="inline-flex items-center gap-2 px-4 py-2 bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold rounded-xl text-xs cursor-pointer transition-colors"
              >
                <span>Choose Excel / CSV File</span>
              </label>
              {csvFile && (
                <p className="text-xs text-amber-300 mt-3 font-semibold">
                  Selected: {csvFile.name} ({(csvFile.size / 1024).toFixed(1)} KB)
                </p>
              )}
            </div>

            {/* Preview of Parsed Rows */}
            {parsedRows.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-white">
                    Preview: {parsedRows.length} Projects Ready to Import
                  </h3>
                  <button
                    onClick={handleImportCsv}
                    disabled={csvUploading}
                    className="px-5 py-2 bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold rounded-xl text-xs transition-all disabled:opacity-50"
                  >
                    {csvUploading ? 'Importing...' : `Import All ${parsedRows.length} Projects`}
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-800 rounded-xl bg-slate-950 max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-900 text-slate-400 uppercase text-[10px] sticky top-0 border-b border-slate-800">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Title</th>
                        <th className="px-3 py-2">Branch</th>
                        <th className="px-3 py-2">Domain</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Price (₹)</th>
                        <th className="px-3 py-2">Featured</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {parsedRows.map((row, i) => (
                        <tr key={i} className="hover:bg-slate-900/50">
                          <td className="px-3 py-2 font-mono text-slate-500">{i + 1}</td>
                          <td className="px-3 py-2 font-semibold text-white max-w-xs truncate">{row.title}</td>
                          <td className="px-3 py-2">{row.branch}</td>
                          <td className="px-3 py-2">{row.domain}</td>
                          <td className="px-3 py-2">{row.type}</td>
                          <td className="px-3 py-2 font-mono text-amber-300">₹{row.price.toLocaleString('en-IN')}</td>
                          <td className="px-3 py-2">{row.featured ? 'TRUE' : 'FALSE'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Edit Existing Titles from Sheet & Catalog */}
        {activeTab === 'edit' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-md space-y-6">
            {/* Tab Header & Quick Stats */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <h2 className="text-lg font-bold text-white">Edit Existing Project Titles</h2>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                    Live Excel Editor
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Search and edit existing projects from your Excel sheets or catalog. Updated costs, titles, domains, and branches are <strong>automatically synced to project_catalog_data.xlsx & .csv</strong> on the server.
                </p>
              </div>

              <button
                type="button"
                onClick={() => loadExistingProjects(true)}
                disabled={loadingExisting}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition-all active:scale-95 disabled:opacity-50"
                title="Refresh project list"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingExisting ? 'animate-spin text-amber-400' : ''}`} />
                <span>{loadingExisting ? 'Refreshing...' : 'Refresh Titles'}</span>
              </button>
            </div>

            {/* Notifications */}
            {editSuccessMsg && (
              <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-950/80 border border-emerald-800 text-emerald-300 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <div className="flex-1">{editSuccessMsg}</div>
                <button
                  type="button"
                  onClick={() => setEditSuccessMsg(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {editErrorMsg && (
              <div className="flex items-center gap-2 p-3.5 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <div className="flex-1">{editErrorMsg}</div>
                <button
                  type="button"
                  onClick={() => setEditErrorMsg(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Project List Quick View Pills: All / Duplicates / Similar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTitleMatchFilter('all');
                  setCurrentPage(1);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                  titleMatchFilter === 'all'
                    ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-sm'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                <span>All Titles</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/20 font-mono">
                  {existingProjects.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTitleMatchFilter('duplicates');
                  setCurrentPage(1);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                  titleMatchFilter === 'duplicates'
                    ? 'bg-rose-500 text-white border-rose-400 shadow-sm'
                    : 'bg-slate-950 text-rose-300 border-rose-900/60 hover:border-rose-700'
                }`}
              >
                <CopyCheck className="w-3.5 h-3.5" />
                <span>Duplicate Titles</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/25 font-mono">
                  {titleAnalysis.duplicateIds.size}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTitleMatchFilter('similar');
                  setCurrentPage(1);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                  titleMatchFilter === 'similar'
                    ? 'bg-violet-500 text-white border-violet-400 shadow-sm'
                    : 'bg-slate-950 text-violet-300 border-violet-900/60 hover:border-violet-700'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Similar Titles</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/25 font-mono">
                  {titleAnalysis.similarIds.size}
                </span>
              </button>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-3">
              <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={editSearch}
                    onChange={(e) => {
                      setEditSearch(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Search by title, domain, branch, or ID..."
                    className="w-full pl-9 pr-8 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
                  />
                  {editSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditSearch('');
                        setCurrentPage(1);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="w-full lg:w-40">
                  <select
                    value={editPriceFilter}
                    onChange={(e) => {
                      setEditPriceFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white outline-none cursor-pointer focus:border-amber-400"
                    aria-label="Filter by budget"
                  >
                    {EDIT_PRICE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-full lg:w-40">
                  <select
                    value={editDomainFilter}
                    onChange={(e) => {
                      setEditDomainFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white outline-none cursor-pointer focus:border-amber-400"
                  >
                    <option value="All">All Domains</option>
                    {DOMAIN_OPTIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-full lg:w-36">
                  <select
                    value={editBranchFilter}
                    onChange={(e) => {
                      setEditBranchFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white outline-none cursor-pointer focus:border-amber-400"
                  >
                    <option value="All">All Branches</option>
                    {BRANCH_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-full lg:w-48 flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl px-2.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <select
                    value={editSortBy}
                    onChange={(e) => {
                      setEditSortBy(e.target.value as any);
                      setCurrentPage(1);
                    }}
                    className="w-full py-2.5 bg-transparent text-xs text-white outline-none cursor-pointer"
                    aria-label="Sort project list"
                  >
                    <option value="recent" className="bg-slate-900">Last In First (Newest)</option>
                    <option value="price-asc" className="bg-slate-900">Price: Low to High</option>
                    <option value="price-desc" className="bg-slate-900">Price: High to Low</option>
                    <option value="title-asc" className="bg-slate-900">Title: A to Z</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between text-xs text-slate-400 pt-1">
                <div>
                  Showing <span className="text-amber-400 font-bold">{filteredExisting.length}</span> matching titles{' '}
                  <span className="text-slate-600">({existingProjects.length} total in catalog)</span>
                </div>

                {(editSearch || editDomainFilter !== 'All' || editBranchFilter !== 'All' || editPriceFilter !== 'all' || titleMatchFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditSearch('');
                      setEditDomainFilter('All');
                      setEditBranchFilter('All');
                      setEditPriceFilter('all');
                      setTitleMatchFilter('all');
                      setCurrentPage(1);
                    }}
                    className="text-amber-400 hover:text-amber-300 font-semibold underline text-xs"
                  >
                    Reset All Filters
                  </button>
                )}
              </div>
            </div>

            {/* Existing Titles Table */}
            {loadingExisting && existingProjects.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-amber-400" />
                <span>Loading existing titles from catalog & Excel sheet...</span>
              </div>
            ) : filteredExisting.length === 0 ? (
              <div className="py-12 text-center text-slate-400 bg-slate-950 rounded-xl border border-slate-800">
                <p className="text-sm font-semibold text-white mb-1">No matching titles found</p>
                <p className="text-xs">Try adjusting your search query or branch/domain filters.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="overflow-x-auto border border-slate-800 rounded-xl bg-slate-950">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-900 text-slate-400 uppercase text-[10px] tracking-wider sticky top-0 border-b border-slate-800">
                      <tr>
                        <th className="px-3.5 py-3 w-12">#</th>
                        <th className="px-3.5 py-3">Title</th>
                        <th className="px-3.5 py-3">Branch</th>
                        <th className="px-3.5 py-3">Domain</th>
                        <th className="px-3.5 py-3">Type</th>
                        <th className="px-3.5 py-3">Cost (₹)</th>
                        <th className="px-3.5 py-3">Status</th>
                        <th className="px-3.5 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {paginatedProjects.map((project, idx) => {
                        const serialNum = (currentPage - 1) * pageSize + idx + 1;
                        const dupCount = titleAnalysis.duplicateCountsById.get(project.id) || 0;
                        const similarMatches = titleAnalysis.similarMatchesById.get(project.id) || [];
                        return (
                          <tr
                            key={project.id}
                            className="hover:bg-slate-900/60 transition-colors group"
                          >
                            <td className="px-3.5 py-3 font-mono text-slate-500 text-[11px]">
                              #{serialNum}
                            </td>
                            <td className="px-3.5 py-3 max-w-sm">
                              <div className="font-semibold text-white group-hover:text-amber-300 transition-colors leading-snug">
                                {project.title}
                              </div>
                              {(dupCount > 1 || similarMatches.length > 0) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {dupCount > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTitleMatchFilter('duplicates');
                                        setEditSearch(project.title);
                                        setCurrentPage(1);
                                      }}
                                      className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-950/90 text-rose-300 border border-rose-700/80 hover:bg-rose-900 transition-colors"
                                      title="Click to show all duplicate copies of this title"
                                    >
                                      <CopyCheck className="w-2.5 h-2.5" />
                                      <span>Duplicate ({dupCount}x)</span>
                                    </button>
                                  )}
                                  {similarMatches.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTitleMatchFilter('similar');
                                        setEditSearch('');
                                        setCurrentPage(1);
                                      }}
                                      className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-950/90 text-violet-300 border border-violet-700/80 hover:bg-violet-900 transition-colors max-w-xs truncate"
                                      title={`Similar to: ${similarMatches[0].project.title}`}
                                    >
                                      <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                      <span className="truncate">
                                        Similar ({similarMatches[0].score}%): {similarMatches[0].project.title}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                              <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                                {project.description}
                              </div>
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap gap-1">
                                {parseBranches(project.branch).map((b) => (
                                  <span
                                    key={b}
                                    className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-medium"
                                  >
                                    {b}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap gap-1">
                                {parseDomains(project.domain).map((d) => (
                                  <span
                                    key={d}
                                    className="px-2 py-0.5 rounded-full bg-cyan-950 text-cyan-300 border border-cyan-800/60 text-[10px] font-semibold"
                                  >
                                    {d}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  project.type === 'Product'
                                    ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-800'
                                    : 'bg-blue-950/80 text-blue-300 border border-blue-800'
                                }`}
                              >
                                {project.type}
                              </span>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap font-mono font-bold text-amber-300">
                              ₹{project.price.toLocaleString('en-IN')}
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {project.source === 'custom' ? (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-950 text-indigo-300 border border-indigo-800">
                                    Custom
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                                    Sheet
                                  </span>
                                )}
                                {project.isEdited && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-950 text-teal-300 border border-teal-800">
                                    Edited
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3.5 py-3 whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(project)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs shadow-sm transition-all active:scale-95"
                                  title="Edit Title, Cost, Domain & Specs"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteProject(project.id, project.title)}
                                  disabled={deletingId === project.id}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 border border-transparent hover:border-rose-900/60 transition-all"
                                  title="Permanently delete project from catalog"
                                >
                                  <Trash2 className={`w-3.5 h-3.5 ${deletingId === project.id ? 'animate-spin text-rose-400' : ''}`} />
                                </button>

                                {project.isEdited && (
                                  <button
                                    type="button"
                                    onClick={() => handleResetProject(project.id, project.title)}
                                    disabled={resettingId === project.id}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-amber-300 hover:bg-slate-800 border border-transparent hover:border-amber-900 transition-all"
                                    title="Reset back to original sheet values"
                                  >
                                    <RotateCcw className={`w-3.5 h-3.5 ${resettingId === project.id ? 'animate-spin' : ''}`} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between gap-2 pt-2 text-xs text-slate-400">
                    <div>
                      Page <strong className="text-white">{currentPage}</strong> of <strong className="text-white">{totalPages}</strong>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-950 transition-colors flex items-center gap-1"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>

                      <div className="hidden sm:flex items-center gap-1">
                        {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                          let pageNum = currentPage;
                          if (totalPages <= 5) {
                            pageNum = i + 1;
                          } else if (currentPage <= 3) {
                            pageNum = i + 1;
                          } else if (currentPage >= totalPages - 2) {
                            pageNum = totalPages - 4 + i;
                          } else {
                            pageNum = currentPage - 2 + i;
                          }
                          return (
                            <button
                              key={pageNum}
                              type="button"
                              onClick={() => setCurrentPage(pageNum)}
                              className={`w-8 h-8 rounded-lg text-xs font-semibold transition-all ${
                                currentPage === pageNum
                                  ? 'bg-amber-400 text-slate-950 font-bold'
                                  : 'bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800'
                              }`}
                            >
                              {pageNum}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-950 transition-colors flex items-center gap-1"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Google Sheet & Excel Auto-Sync */}
        {activeTab === 'sheet' && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-md space-y-6">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h2 className="text-lg font-bold text-white">Google Sheet & Excel Auto-Update System</h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
                  Real-time Auto Sync
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Whenever you add, edit, or batch-upload projects, your catalog data is <strong>automatically updated in your Excel files</strong> (.xlsx & .csv) and pushed exclusively to your <strong>Project Catalog Google Sheet</strong>.
              </p>
            </div>

            {webhookSaveMsg && (
              <div className="flex items-center gap-2 p-3.5 rounded-xl bg-slate-950 border border-amber-500/50 text-amber-300 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-amber-400" />
                <span>{webhookSaveMsg}</span>
              </div>
            )}

            {syncMessage && (
              <div className="flex items-center gap-2 p-3.5 rounded-xl bg-slate-800 border border-slate-700 text-emerald-300 text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{syncMessage}</span>
              </div>
            )}

            {/* Grid of Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Card 1: Local Microsoft Excel File Auto-Update */}
              <div className="bg-slate-950 border border-emerald-500/30 rounded-xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                      Excel Auto-Update
                    </span>
                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800">
                      Always Active
                    </span>
                  </div>

                  <h3 className="font-bold text-white text-base mb-1.5 flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                    <span>One Unified Excel Sheet (.xlsx)</span>
                  </h3>

                  <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                    All catalog projects are combined into one unified Excel sheet (<strong>project_catalog_data.xlsx</strong>, single <em>Projects</em> tab). Whenever you add, edit, or delete any title, it updates automatically with newest entries appended at the bottom.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-900">
                  <a
                    href="/api/projects?export=xlsx"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs transition-all shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Unified Excel (.xlsx)</span>
                  </a>
                  <a
                    href="/api/projects?export=csv"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV Backup (.csv)</span>
                  </a>
                </div>
              </div>

              {/* Card 2: Pull Latest Live from Google Sheet */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                      Google Sheets
                    </span>
                    <a
                      href={GOOGLE_SHEET_VIEW_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-bold text-teal-400 hover:text-teal-300 flex items-center gap-1"
                    >
                      <span>Open Catalog Sheet</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>

                  <h3 className="font-bold text-white text-base mb-1.5 flex items-center gap-2">
                    <Table className="w-4 h-4 text-amber-400" />
                    <span>Pull Live Rows from Google Sheet</span>
                  </h3>

                  <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                    If you edited or added rows directly inside your Project Catalog Google Sheet, click below to re-fetch the sheet live and clear the website cache.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-900">
                  <button
                    onClick={handleSyncWithSheet}
                    disabled={syncing}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs transition-all disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Fetching Sheet...' : 'Sync with Sheet Now'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Card 3: Live Google Sheet Webhook Auto-Update Setup */}
            <div className="p-6 bg-slate-950 border border-slate-800 rounded-xl">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <h3 className="font-bold text-white text-sm">
                    Direct Catalog Google Sheet Auto-Update (Apps Script Webhook)
                  </h3>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    isWebhookConfigured
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                      : 'bg-amber-950 text-amber-300 border border-amber-800'
                  }`}
                >
                  {isWebhookConfigured ? 'Catalog Webhook Connected' : 'Optional Cloud Webhook'}
                </span>
              </div>

              <p className="text-xs text-slate-400 mb-4 leading-relaxed">
                Deploy the Apps Script below strictly inside your <strong>Project Catalog Google Sheet</strong> (not any separate Google Form sheet) so every new or edited catalog project syncs only to your catalog spreadsheet.
              </p>

              {/* Webhook Input Field */}
              <div className="flex flex-col sm:flex-row gap-2 mb-4">
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-amber-400"
                />
                <button
                  onClick={() => handleSaveWebhook(false)}
                  disabled={savingWebhook || !webhookUrl.trim()}
                  className="px-4 py-2.5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold rounded-xl text-xs transition-all disabled:opacity-50"
                >
                  {savingWebhook ? 'Saving...' : 'Save Webhook'}
                </button>
                {isWebhookConfigured && (
                  <button
                    onClick={() => handleSaveWebhook(true)}
                    disabled={savingWebhook}
                    className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs border border-slate-700 transition-all disabled:opacity-50"
                  >
                    Sync Custom Titles to Sheet
                  </button>
                )}
              </div>

              {/* Step-by-Step 30-Second Setup Guide */}
              <details className="mt-4 pt-3 border-t border-slate-900 group">
                <summary className="text-xs text-amber-400 hover:text-amber-300 font-semibold cursor-pointer">
                  ▶ How to set up Project Catalog Google Sheet Auto-Update in 30 seconds
                </summary>
                <div className="mt-3 space-y-2.5 text-xs text-slate-300 bg-slate-900/70 p-4 rounded-xl border border-slate-800">
                  <p>
                    1. Open your{' '}
                    <a
                      href={GOOGLE_SHEET_VIEW_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-teal-400 underline font-bold"
                    >
                      Project Catalog Google Sheet
                    </a>
                    .
                  </p>
                  <p>2. In the top menu, click <strong>Extensions &gt; Apps Script</strong>.</p>
                  <p>3. Delete any default code and paste the script below:</p>

                  <div className="relative my-2">
                    <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-slate-300 font-mono overflow-x-auto">
                      {CATALOG_APPS_SCRIPT_CODE}
                    </pre>
                    <button
                      type="button"
                      onClick={handleCopyScript}
                      className="absolute top-2 right-2 px-2.5 py-1 rounded bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-[10px] flex items-center gap-1"
                    >
                      {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCode ? 'Copied!' : 'Copy Script'}</span>
                    </button>
                  </div>

                  <p>4. Click <strong>Deploy &gt; New deployment</strong>, select type <strong>Web app</strong>.</p>
                  <p>5. Under <em>Execute as</em> choose <strong>Me</strong>, and under <em>Who has access</em> choose <strong>Anyone</strong>.</p>
                  <p>6. Click <strong>Deploy</strong>, copy the generated Web app URL, and paste it into the box above.</p>
                </div>
              </details>
            </div>
          </div>
        )}
      </div>

      {/* Edit Project Modal */}
      {editingProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="fixed inset-0"
            onClick={() => !editSaving && setEditingProject(null)}
          />
          <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-10 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-800 bg-slate-900/90 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-400/10 text-amber-400 border border-amber-400/20">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base sm:text-lg leading-tight">
                    Edit Project Specifications
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
                    <span className="font-mono">ID: {editingProject.id}</span>
                    <span>•</span>
                    <span className="capitalize">{editingProject.source || 'Sheet'} origin</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => !editSaving && setEditingProject(null)}
                disabled={editSaving}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Scrollable Form Body */}
            <form onSubmit={handleSaveEdit} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {editErrorMsg && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{editErrorMsg}</span>
                </div>
              )}

              {/* Title Field */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Project Title / Name *
                </label>
                <input
                  type="text"
                  required
                  value={editFormData.title}
                  onChange={(e) => setEditFormData({ ...editFormData, title: e.target.value })}
                  placeholder="e.g. Real-Time Object Tracking Robot Using YOLO"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                />
              </div>

              {/* Branch Multi-Select & Domain Multi-Select */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Engineering Branch(es) *
                    </label>
                    <span className="text-[11px] text-amber-400 font-semibold">
                      {editFormData.branches.length} selected
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-2">
                    Select one or multiple branches (e.g. ECE, EEE, Mechanical for interdisciplinary projects)
                  </p>
                  <div className="flex flex-wrap gap-1.5 p-2 bg-slate-950 border border-slate-700 rounded-xl">
                    {BRANCH_OPTIONS.map((b) => {
                      const isSelected = editFormData.branches.includes(b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setEditFormData((prev) => {
                              const exists = prev.branches.includes(b);
                              if (exists) {
                                const next = prev.branches.filter((x) => x !== b);
                                return { ...prev, branches: next.length > 0 ? next : [b] };
                              } else {
                                return { ...prev, branches: [...prev.branches, b] };
                              }
                            });
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 active:scale-95 ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950 shadow-sm'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 hover:border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                          <span>{b}</span>
                        </button>
                      );
                    })}
                  </div>
                  {editFormData.branches.includes('Other') && (
                    <input
                      type="text"
                      value={editFormData.customBranch}
                      onChange={(e) => setEditFormData({ ...editFormData, customBranch: e.target.value })}
                      placeholder="Enter custom branch (e.g. Chemical, Aeronautical)..."
                      className="mt-2 w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:border-amber-400 outline-none"
                    />
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                      Technology Domain(s) *
                    </label>
                    <span className="text-[11px] text-amber-400 font-semibold">
                      {editFormData.domains.length} selected
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-2">
                    Select one or multiple domains (e.g. IoT, Embedded, Robotics)
                  </p>
                  <div className="flex flex-wrap gap-1.5 p-2 bg-slate-950 border border-slate-700 rounded-xl">
                    {DOMAIN_OPTIONS.map((d) => {
                      const isSelected = editFormData.domains.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setEditFormData((prev) => {
                              const exists = prev.domains.includes(d);
                              if (exists) {
                                const next = prev.domains.filter((x) => x !== d);
                                return { ...prev, domains: next.length > 0 ? next : [d] };
                              } else {
                                return { ...prev, domains: [...prev.domains, d] };
                              }
                            });
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 active:scale-95 ${
                            isSelected
                              ? 'bg-amber-400 text-slate-950 shadow-sm'
                              : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 hover:border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 text-slate-950 stroke-[3]" />}
                          <span>{d}</span>
                        </button>
                      );
                    })}
                  </div>
                  {editFormData.domains.includes('Other') && (
                    <input
                      type="text"
                      value={editFormData.customDomain}
                      onChange={(e) => setEditFormData({ ...editFormData, customDomain: e.target.value })}
                      placeholder="Enter custom domain (e.g. Blockchain, Biomedical Signals)..."
                      className="mt-2 w-full px-3.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs focus:border-amber-400 outline-none"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Project Type
                  </label>
                  <select
                    value={editFormData.type}
                    onChange={(e) => setEditFormData({ ...editFormData, type: e.target.value as ProjectKind })}
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs outline-none cursor-pointer focus:border-amber-400"
                  >
                    <option value="Prototype">Prototype</option>
                    <option value="Product">Product</option>
                  </select>
                </div>
              </div>

              {/* Price & Tags */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Estimated Cost / Price (₹) *
                  </label>
                  <div className="relative">
                    <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="number"
                      required
                      value={editFormData.price}
                      onChange={(e) => setEditFormData({ ...editFormData, price: e.target.value })}
                      placeholder="15000"
                      className="w-full pl-9 pr-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm font-mono focus:border-amber-400 outline-none"
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Catalog cost estimation in Indian Rupees
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Technology Tags (comma separated)
                  </label>
                  <input
                    type="text"
                    value={editFormData.tags}
                    onChange={(e) => setEditFormData({ ...editFormData, tags: e.target.value })}
                    placeholder="YOLO, AI, Computer Vision, Raspberry Pi"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Project Description & Overview
                </label>
                <textarea
                  rows={4}
                  value={editFormData.description}
                  onChange={(e) => setEditFormData({ ...editFormData, description: e.target.value })}
                  placeholder="Describe the hardware, sensors, algorithms, or application flow..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-xs sm:text-sm focus:border-amber-400 outline-none resize-y"
                />
              </div>

              {/* Video URL */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Demo Video Link (Optional)
                </label>
                <input
                  type="url"
                  value={editFormData.demoVideoUrl}
                  onChange={(e) => setEditFormData({ ...editFormData, demoVideoUrl: e.target.value })}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-white text-sm focus:border-amber-400 outline-none"
                />
              </div>

              {/* Featured toggle */}
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="modalFeatured"
                  checked={editFormData.featured}
                  onChange={(e) => setEditFormData({ ...editFormData, featured: e.target.checked })}
                  className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-amber-400 focus:ring-amber-400"
                />
                <label htmlFor="modalFeatured" className="text-xs font-semibold text-slate-300 cursor-pointer">
                  Feature this project in top picks banner & badges
                </label>
              </div>

              {/* Modal Footer Controls */}
              <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => handleDeleteProject(editingProject.id, editingProject.title)}
                  disabled={editSaving || deletingId === editingProject.id}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-950/70 hover:bg-rose-900 text-rose-300 hover:text-white border border-rose-800/80 text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                  title="Permanently remove project from catalog & Excel files"
                >
                  <Trash2 className={`w-3.5 h-3.5 text-rose-400 ${deletingId === editingProject.id ? 'animate-spin' : ''}`} />
                  <span>{deletingId === editingProject.id ? 'Deleting Project...' : 'Delete Project'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => !editSaving && setEditingProject(null)}
                    disabled={editSaving || deletingId === editingProject.id}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={editSaving || deletingId === editingProject.id}
                    className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold text-xs shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${editSaving ? 'animate-spin' : 'hidden'}`} />
                    <span>{editSaving ? 'Saving Changes...' : 'Save Changes & Update Excel'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
