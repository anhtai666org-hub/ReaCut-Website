import type { EditorAPI, MediaAsset, Project, RecentProject } from "../core/types";

const DB_NAME = "reacut-browser";
const DB_VERSION = 1;
const PROJECT_STORE = "projects";
const ASSET_STORE = "assets";
const AUTOSAVE_KEY = "autosave";
const RECENT_KEY = "recent";
const objectUrls = new Map<string, string>();

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECT_STORE)) db.createObjectStore(PROJECT_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(ASSET_STORE)) db.createObjectStore(ASSET_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Cannot open browser storage."));
  });
}
async function store<T>(name: string, mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = action(tx.objectStore(name));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Browser storage operation failed."));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function readMeta<T>(key: string, fallback: T): Promise<T> {
  const value = localStorage.getItem("reacut:" + key);
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}
function writeMeta(key: string, value: unknown) { localStorage.setItem("reacut:" + key, JSON.stringify(value)); }
function uid() { return crypto.randomUUID?.() ?? (Date.now() + "-" + Math.random().toString(36).slice(2)); }
function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = accept; input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}
function mediaInfo(file: File): Promise<{ duration: number; width: number; height: number; hasAudio: boolean }> {
  const url = URL.createObjectURL(file);
  return new Promise(resolve => {
    if (file.type.startsWith("image/")) {
      const image = new Image();
      image.onload = () => { resolve({ duration: 5, width: image.naturalWidth, height: image.naturalHeight, hasAudio: false }); URL.revokeObjectURL(url); };
      image.onerror = () => { resolve({ duration: 5, width: 0, height: 0, hasAudio: false }); URL.revokeObjectURL(url); };
      image.src = url; return;
    }
    const media = document.createElement(file.type.startsWith("audio/") ? "audio" : "video");
    media.preload = "metadata";
    media.onloadedmetadata = () => {
      const isVideo = media.tagName === "VIDEO";
      const video = media as HTMLVideoElement;
      resolve({ duration: Number.isFinite(media.duration) ? media.duration : 0, width: isVideo ? video.videoWidth : 0, height: isVideo ? video.videoHeight : 0, hasAudio: file.type.startsWith("audio/") || isVideo });
      URL.revokeObjectURL(url);
    };
    media.onerror = () => { resolve({ duration: 0, width: 0, height: 0, hasAudio: file.type.startsWith("audio/") }); URL.revokeObjectURL(url); };
    media.src = url;
  });
}
async function importFiles(files: File[]): Promise<MediaAsset[]> {
  const accepted = files.filter(file => file.type.startsWith("video/") || file.type.startsWith("audio/") || file.type.startsWith("image/"));
  const assets: MediaAsset[] = [];
  for (const file of accepted) {
    const id = uid();
    const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "image";
    const info = await mediaInfo(file);
    const url = URL.createObjectURL(file);
    objectUrls.set(id, url);
    const asset: MediaAsset = { id, name: file.name, path: "browser://assets/" + id, url, kind, duration: info.duration, width: info.width, height: info.height, fps: 30, hasAudio: info.hasAudio };
    await store(ASSET_STORE, "readwrite", s => s.put({ id, blob: file, name: file.name, type: file.type, size: file.size }));
    assets.push(asset);
  }
  return assets;
}
async function hydrate(project: Project | null): Promise<Project | null> {
  if (!project) return null;
  const next = structuredClone(project);
  for (const asset of next.assets) {
    const saved = await store<{ id: string; blob: Blob } | undefined>(ASSET_STORE, "readonly", s => s.get(asset.id));
    if (!saved?.blob) { asset.missing = true; continue; }
    const previous = objectUrls.get(asset.id);
    if (previous) URL.revokeObjectURL(previous);
    const url = URL.createObjectURL(saved.blob);
    objectUrls.set(asset.id, url); asset.url = url; asset.missing = false;
  }
  return next;
}
function serializable(project: Project): Project {
  const next = structuredClone(project);
  for (const asset of next.assets) { asset.url = ""; delete asset.thumbnail; delete asset.previewUrl; }
  return next;
}
async function saveRecent(project: Project, path: string) {
  const recent = await readMeta<RecentProject[]>(RECENT_KEY, []);
  const entry = { path, name: project.name, updatedAt: new Date().toISOString() };
  writeMeta(RECENT_KEY, [entry, ...recent.filter(item => item.path !== path)].slice(0, 20));
}
function downloadText(text: string, filename: string, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const implemented: Partial<EditorAPI> = {
  setUILanguage: async language => { document.documentElement.lang = language; },
  importMedia: async () => importFiles(await pickFiles("video/*,audio/*,image/*")),
  relinkAsset: async asset => {
    const files = await pickFiles("video/*,audio/*,image/*", false);
    if (!files[0]) return null;
    const replacement = (await importFiles(files))[0];
    if (!replacement) return null;
    const saved = await store<{ blob: Blob } | undefined>(ASSET_STORE, "readonly", s => s.get(replacement.id));
    if (!saved?.blob) return null;
    await store(ASSET_STORE, "readwrite", s => s.put({ id: asset.id, blob: saved.blob, name: files[0].name, type: files[0].type, size: files[0].size }));
    await store(ASSET_STORE, "readwrite", s => s.delete(replacement.id));
    const oldUrl = objectUrls.get(replacement.id);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    objectUrls.delete(replacement.id);
    objectUrls.set(asset.id, replacement.url);
    return { ...replacement, id: asset.id, path: "browser://assets/" + asset.id, name: files[0].name };
  },
  getFontFamilies: async () => ["Arial", "sans-serif", "serif", "monospace"],
  getStartupProject: async () => null,
  openProject: async () => {
    const files = await pickFiles(".reacut,application/json", false);
    if (!files[0]) return null;
    const parsed = JSON.parse(await files[0].text()) as Project;
    return { project: (await hydrate(parsed))!, path: "browser://projects/" + parsed.id };
  },
  saveProject: async project => {
    const path = "browser://projects/" + project.id;
    await store(PROJECT_STORE, "readwrite", s => s.put({ id: project.id, project: serializable(project), updatedAt: new Date().toISOString() }));
    await saveRecent(project, path); return path;
  },
  autosaveProject: async project => {
    await store(PROJECT_STORE, "readwrite", s => s.put({ id: AUTOSAVE_KEY, project: serializable(project), updatedAt: new Date().toISOString() }));
  },
  getAutosave: async () => {
    const saved = await store<{ project: Project } | undefined>(PROJECT_STORE, "readonly", s => s.get(AUTOSAVE_KEY));
    return hydrate(saved?.project ?? null);
  },
  getRecentProjects: async () => readMeta<RecentProject[]>(RECENT_KEY, []),
  openRecentProject: async path => {
    const id = path.split("/").pop() ?? "";
    const saved = await store<{ project: Project } | undefined>(PROJECT_STORE, "readonly", s => s.get(id));
    if (!saved?.project) throw new Error("Không tìm thấy dự án trong bộ nhớ trình duyệt.");
    return { project: (await hydrate(saved.project))!, path };
  },
  chooseExportPath: async name => "download://" + name,
  getExportEncoders: async () => ({ videoToolbox: false }),
  getSystemInfo: async () => ({ version: "0.9.1-web", platform: "browser", ffmpeg: false }),
  readTextFile: async extensions => {
    const files = await pickFiles(extensions.map(ext => ext.startsWith(".") ? ext : "." + ext).join(","), false);
    return files[0] ? { text: await files[0].text(), name: files[0].name } : null;
  },
  writeTextFile: async (text, name) => { downloadText(text, name, "text/plain;charset=utf-8"); return "download://" + name; },
  getPathForFile: file => "browser://files/" + encodeURIComponent(file.name),
  onMenuAction: callback => {
    const listener = (event: Event) => callback((event as CustomEvent<string>).detail);
    window.addEventListener("reacut-menu-action", listener);
    return () => window.removeEventListener("reacut-menu-action", listener);
  },
  setDirty: () => {}, cancelCloseRequest: () => {}, closeWindow: () => {},
};
export function installBrowserEditorAPI() {
  window.editorAPI = new Proxy(implemented as EditorAPI, {
    get(target, property, receiver) {
      if (Reflect.has(target, property)) return Reflect.get(target, property, receiver);
      if (typeof property !== "string") return undefined;
      return (..._args: unknown[]) => Promise.reject(new Error(property + ": tính năng này cần dịch vụ web chuyên dụng; chưa được giả lập thành công để tránh làm sai dữ liệu."));
    },
  });
}
