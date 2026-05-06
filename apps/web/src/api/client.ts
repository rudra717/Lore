const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type Place = {
  id: string;
  slug: string;
  name: string;
  lat: number;
  lng: number;
  importance: number;
  h3_r9: string;
  summary?: string | null;
};

export type SourceRef = { idx: number; title: string; url: string };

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
  status: "cached" | "generating";
  tour?: Tour;
  task_id?: string;
};

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!resp.ok) throw new Error(`${resp.status} ${resp.statusText}`);
  return resp.json() as Promise<T>;
}

export const api = {
  nearby: (lat: number, lng: number, k = 8) =>
    http<{ places: Place[] }>(`/v1/places/nearby?lat=${lat}&lng=${lng}&k=${k}`),
  search: (q: string, lat?: number, lng?: number) => {
    const params = new URLSearchParams({ q });
    if (lat !== undefined) params.set("lat", String(lat));
    if (lng !== undefined) params.set("lng", String(lng));
    return http<{ results: Place[] }>(`/v1/search?${params}`);
  },
  generate: (
    place_id: string,
    persona: string,
    language: string,
    length_seconds: number,
  ) =>
    http<GenerateResponse>(`/v1/tours/generate`, {
      method: "POST",
      body: JSON.stringify({ place_id, persona, language, length_seconds }),
    }),
  tour: (id: string) => http<Tour>(`/v1/tours/${id}`),
};
