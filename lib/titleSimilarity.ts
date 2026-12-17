import { Project } from './types';

export interface TitleAnalysisResult {
  duplicateGroups: Map<string, Project[]>;
  duplicateIds: Set<string>;
  duplicateCountsById: Map<string, number>;
  similarMatchesById: Map<string, { project: Project; score: number }[]>;
  similarIds: Set<string>;
}

const GLUE_WORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'for',
  'in',
  'on',
  'to',
  'with',
  'and',
  'or',
  'by',
]);

export function normalizeCatalogTitle(title: string): string {
  return (title || '')
    .replace(/\[cite:\s*\d+\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function tokenizeTitle(title: string): string[] {
  return normalizeCatalogTitle(title)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !GLUE_WORDS.has(w));
}

function diceBigrams(a: string, b: string): number {
  const sa = normalizeCatalogTitle(a).replace(/[^a-z0-9]/g, '');
  const sb = normalizeCatalogTitle(b).replace(/[^a-z0-9]/g, '');
  if (!sa || !sb) return 0;
  if (sa === sb) return 1;
  if (sa.length < 2 || sb.length < 2) return 0;

  const map = new Map<string, number>();
  for (let i = 0; i < sa.length - 1; i++) {
    const bg = sa.slice(i, i + 2);
    map.set(bg, (map.get(bg) || 0) + 1);
  }

  let hits = 0;
  for (let i = 0; i < sb.length - 1; i++) {
    const bg = sb.slice(i, i + 2);
    const count = map.get(bg) || 0;
    if (count > 0) {
      hits++;
      map.set(bg, count - 1);
    }
  }

  return (2 * hits) / (sa.length - 1 + sb.length - 1);
}

function jaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  setA.forEach((t) => {
    if (setB.has(t)) intersection++;
  });
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Analyze a list of projects for exact/normalized duplicate titles and high-similarity near-duplicate titles.
 */
export function analyzeProjectTitles(projects: Project[]): TitleAnalysisResult {
  const byNormTitle = new Map<string, Project[]>();
  const tokenized = projects.map((p) => ({
    project: p,
    norm: normalizeCatalogTitle(p.title),
    tokens: tokenizeTitle(p.title),
  }));

  tokenized.forEach(({ project, norm }) => {
    if (!norm) return;
    const list = byNormTitle.get(norm) || [];
    list.push(project);
    byNormTitle.set(norm, list);
  });

  const duplicateGroups = new Map<string, Project[]>();
  const duplicateIds = new Set<string>();
  const duplicateCountsById = new Map<string, number>();

  byNormTitle.forEach((group, norm) => {
    if (group.length > 1) {
      duplicateGroups.set(norm, group);
      group.forEach((p) => {
        duplicateIds.add(p.id);
        duplicateCountsById.set(p.id, group.length);
      });
    }
  });

  const similarMatchesById = new Map<string, { project: Project; score: number }[]>();
  const similarIds = new Set<string>();

  for (let i = 0; i < tokenized.length; i++) {
    const a = tokenized[i];
    if (!a.norm) continue;

    for (let j = i + 1; j < tokenized.length; j++) {
      const b = tokenized[j];
      if (!b.norm || a.norm === b.norm) continue;

      const jac = jaccardSimilarity(a.tokens, b.tokens);
      const dice = diceBigrams(a.project.title, b.project.title);

      if (jac >= 0.65 || dice >= 0.8) {
        const score = Math.round(Math.max(jac, dice) * 100);
        const listA = similarMatchesById.get(a.project.id) || [];
        listA.push({ project: b.project, score });
        similarMatchesById.set(a.project.id, listA);

        const listB = similarMatchesById.get(b.project.id) || [];
        listB.push({ project: a.project, score });
        similarMatchesById.set(b.project.id, listB);

        similarIds.add(a.project.id);
        similarIds.add(b.project.id);
      }
    }
  }

  similarMatchesById.forEach((matches) => {
    matches.sort((x, y) => y.score - x.score);
  });

  return {
    duplicateGroups,
    duplicateIds,
    duplicateCountsById,
    similarMatchesById,
    similarIds,
  };
}
