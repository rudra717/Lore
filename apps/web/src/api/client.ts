const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type Place = {
  id: string;
  slug: string;
  name: string;
  lat: number;
  lng: number;
  importance: number;
  h3_r9: string | number;
  summary?: string | null;
};

export type SourceRef = {
  idx: number;
  title: string;
  url: string;
  source?: string;
};

export type Tour = {
  id: string;
  place_id: string;
  persona: string;
  language: string;
  length_seconds: number;
  text: string;
  source_refs: SourceRef[];
  audio_url: string | null;
};

export type GenerateResponse = {
  status: "cached" | "generating" | "failed";
  tour?: Tour;
  task_id?: string;
  error?: string;
};

export type PersonaOption = {
  slug: string;
  name: string;
  blurb: string;
  emoji: string;
};

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!resp.ok) throw new Error(`${resp.status} ${resp.statusText}`);
  return resp.json() as Promise<T>;
}

function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
    return last.replace(/_/g, " ") || u.hostname;
  } catch {
    return url;
  }
}

type WireRef = { idx?: number; index?: number; title?: string; url: string; source?: string };

function normalizeTour(t: Tour & { source_refs: unknown[] }): Tour {
  return {
    ...t,
    source_refs: (t.source_refs as WireRef[]).map((r) => ({
      idx: r.idx ?? r.index ?? 0,
      title: r.title ?? titleFromUrl(r.url),
      url: r.url,
      source: r.source,
    })),
  };
}

export type IngestResponse = {
  status: "ready" | "ingesting" | "queued";
  task_id: string | null;
  cell_r7: number;
  nearby_count: number;
};

export const api = {
  nearby: (lat: number, lng: number, k = 8) =>
    http<{ places: Place[] }>(`/v1/places/nearby?lat=${lat}&lng=${lng}&k=${k}`),
  search: (q: string, lat?: number, lng?: number) => {
    const params = new URLSearchParams({ q });
    if (lat !== undefined) params.set("lat", String(lat));
    if (lng !== undefined) params.set("lng", String(lng));
    return http<{ results: Place[] }>(`/v1/search?${params}`);
  },
  ingest: (lat: number, lng: number, radius_m = 3000) =>
    http<IngestResponse>(`/v1/ingest`, {
      method: "POST",
      body: JSON.stringify({ lat, lng, radius_m }),
    }),
  generate: async (
    place_id: string,
    persona: string,
    language: string,
    length_seconds: number,
  ): Promise<GenerateResponse> => {
    const r = await http<GenerateResponse>(`/v1/tours/generate`, {
      method: "POST",
      body: JSON.stringify({ place_id, persona, language, length_seconds }),
    });
    return r.tour ? { ...r, tour: normalizeTour(r.tour as Tour & { source_refs: unknown[] }) } : r;
  },
  personas: () => http<{ personas: PersonaOption[] }>(`/v1/meta/personas`),
  tour: async (id: string): Promise<Tour> => {
    const t = await http<Tour>(`/v1/tours/${id}`);
    return normalizeTour(t as Tour & { source_refs: unknown[] });
  },
};
