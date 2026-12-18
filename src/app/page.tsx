"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ImagePlus, FolderOpen, Save, Undo2, Redo2, MousePointer2, Hand, MapPin, Minus, Plus, Maximize, Trash2, Pencil, ImageIcon, GripVertical, Crosshair } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { directoryPicker, loadImage, openDirectory, openFiles, saveProject, type Point, type Project, type Directory } from "@/lib/project";

type Mode = "select" | "move" | "label";
type View = { x: number; y: number; scale: number };
type Position = { x: number; y: number };
type History = { past: Point[][]; present: Point[]; future: Point[][] };
type Drag = { start: Position; view: View; type: "pan" | "select"; additive: boolean };
type LabelDrag = { id: string; index: number; slot: number; startY: number; scrollTop: number; height: number; offsetY: number };
type MarkerDrag = {
  id: string;
  ids: Set<string>;
  start: Position;
  scale: number;
  additive: boolean;
  moved: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
};
type MarkerPreview = { ids: Set<string>; delta: Position };
const emptyHistory: History = { past: [], present: [], future: [] };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const sidebarSpace = (width: number) => width >= 768 ? 332 : 232;

function normalizeSearch(text: string) {
  return text.trim().toLocaleLowerCase("es-CL").normalize("NFD").replace(/[\u0300-\u0301\u0308]/g, "");
}

function matchesSearch(point: Pick<Point, "label" | "notes">, query: string) {
  return !query || normalizeSearch(point.label).includes(query) || normalizeSearch(point.notes).includes(query);
}

export default function Home() {
  const [project, setProject] = useState<Project | null>(null);
  const [history, setHistory] = useState<History>(emptyHistory);
  const [mode, setMode] = useState<Mode>("select");
  const [space, setSpace] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [marquee, setMarquee] = useState<{ start: Position; end: Position } | null>(null);
  const [draft, setDraft] = useState<({ x: number; y: number; id?: string }) | null>(null);
  const [notes, setNotes] = useState("");
  const [label, setLabel] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [labelDrag, setLabelDrag] = useState<LabelDrag | null>(null);
  const labelList = useRef<HTMLDivElement>(null);
  const labelDragRef = useRef<LabelDrag | null>(null);
  const markerDragRef = useRef<MarkerDrag | null>(null);
  const [markerPreview, setMarkerPreview] = useState<MarkerPreview | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const directory = useRef<Directory | undefined>(undefined);
  const drag = useRef<Drag | null>(null);
  const points = history.present;
  const query = normalizeSearch(search);
  const matches = useMemo(() => query ? points.filter(point => matchesSearch(point, query)) : points, [points, query]);
  const displayedPoints = markerPreview ? matches.map(point => markerPreview.ids.has(point.id) ? {
    ...point,
    x: point.x + markerPreview.delta.x,
    y: point.y + markerPreview.delta.y,
  } : point) : matches;
  const previewPoint = displayedPoints.find(point => point.id === selected.at(-1));
  const previewSize = project ? Math.min(100, project.width, project.height) : 100;
  const activeMode = space && mode === "select" ? "move" : mode;

  const fit = useCallback((image: Project | null = project) => {
    if (!canvas.current || !image) return;
    const { clientWidth: width, clientHeight: height } = canvas.current;
    const side = sidebarSpace(width);
    const available = Math.max(100, width - side - 48);
    const scale = Math.min(1, available / image.width, Math.max(100, height - 148) / image.height);
    setView({ scale, x: side + (width - side - image.width * scale) / 2, y: (height - image.height * scale) / 2 });
  }, [project]);

  useEffect(() => {
    if (!project || !canvas.current) return;
    const observer = new ResizeObserver(() => fit(project));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [project, fit]);

  const zoom = useCallback((factor: number, anchor?: Position) => {
    setView(v => {
      const p = anchor ?? { x: (canvas.current?.clientWidth ?? 0) / 2, y: (canvas.current?.clientHeight ?? 0) / 2 };
      const scale = clamp(v.scale * factor, 0.001, 32);
      const ratio = scale / v.scale;
      return { scale, x: p.x - (p.x - v.x) * ratio, y: p.y - (p.y - v.y) * ratio };
    });
  }, []);

  const update = useCallback((fn: (previous: Point[]) => Point[]) => {
    setHistory(h => ({ past: [...h.past, h.present], present: fn(h.present), future: [] }));
  }, []);
  const undo = useCallback(() => {
    setHistory(h => h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h);
    setSelected([]);
  }, []);
  const redo = useCallback(() => {
    setHistory(h => h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h);
    setSelected([]);
  }, []);
  const remove = useCallback(() => {
    if (!selected.length) return;
    update(p => p.filter(item => !selected.includes(item.id)));
    setSelected([]);
  }, [selected, update]);

  function deleteLabel(id: string) {
    update(previous => previous.filter(point => point.id !== id));
    setSelected(previous => previous.filter(value => value !== id));
  }

  function reorderLabel(id: string, slot: number) {
    const from = matches.findIndex(point => point.id === id);
    if (from === -1) return;
    const destination = clamp(slot > from ? slot - 1 : slot, 0, matches.length - 1);
    if (destination === from) return;
    const ordered = [...matches];
    ordered.splice(destination, 0, ...ordered.splice(from, 1));
    const visible = new Set(matches.map(point => point.id));
    update(previous => {
      let index = 0;
      return previous.map(point => visible.has(point.id) ? ordered[index++] : point);
    });
  }

  function filterLabels(value: string) {
    setSearch(value);
    const nextQuery = normalizeSearch(value);
    const visible = new Set(points.filter(point => matchesSearch(point, nextQuery)).map(point => point.id));
    setSelected(ids => ids.filter(id => visible.has(id)));
    if (labelList.current) labelList.current.scrollTop = 0;
  }

  function labelDropSlot(clientY: number) {
    const list = labelList.current;
    if (!list) return 0;
    const bounds = list.getBoundingClientRect();
    if (clientY < bounds.top + 24) list.scrollTop -= 16;
    else if (clientY > bounds.bottom - 24) list.scrollTop += 16;
    const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-label-row]"));
    const contentY = clientY - bounds.top + list.scrollTop;
    const slot = rows.findIndex(row => contentY < row.offsetTop + row.offsetHeight / 2);
    return slot === -1 ? rows.length : slot;
  }

  function startLabelDrag(e: ReactPointerEvent<HTMLElement>, id: string, index: number) {
    const row = e.currentTarget.closest<HTMLElement>("[data-label-row]");
    const list = labelList.current;
    if (e.button !== 0 || !row || !list) return;
    const next = { id, index, slot: index, startY: e.clientY, scrollTop: list.scrollTop, height: row.offsetHeight, offsetY: 0 };
    labelDragRef.current = next;
    setLabelDrag(next);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function moveLabelDrag(e: ReactPointerEvent<HTMLElement>) {
    const current = labelDragRef.current;
    if (!current) return;
    const slot = labelDropSlot(e.clientY);
    const list = labelList.current;
    if (!list) return;
    const next = { ...current, slot, offsetY: e.clientY - current.startY + list.scrollTop - current.scrollTop };
    labelDragRef.current = next;
    setLabelDrag(next);
  }

  function finishLabelDrag(e: ReactPointerEvent<HTMLElement>) {
    const current = labelDragRef.current;
    if (current && Math.abs(e.clientY - current.startY) > 3) reorderLabel(current.id, labelDropSlot(e.clientY));
    cancelLabelDrag();
  }

  function cancelLabelDrag() {
    labelDragRef.current = null;
    setLabelDrag(null);
  }

  function previewRowOffset(index: number) {
    if (!labelDrag) return 0;
    const { index: from, slot, height, offsetY } = labelDrag;
    if (index === from) return offsetY;
    if (index > from && index < slot) return -height;
    if (index < from && index >= slot) return height;
    return 0;
  }

  function install(image: Project, handle?: Directory) {
    if (project) URL.revokeObjectURL(project.url);
    directory.current = handle;
    setSearch("");
    setProject(image); setHistory({ ...emptyHistory, present: image.points }); setSelected([]); setMode("select"); setSpace(false);
    fit(image); setNotice("");
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      if (error instanceof DOMException) {
        if (error.name === "AbortError") return;
        const messages: Record<string, string> = {
          NotAllowedError: "No se concedió permiso para acceder a los archivos.",
          NotFoundError: "No se encontró el archivo o la carpeta.",
          EncodingError: "No fue posible decodificar la imagen PNG.",
          SecurityError: "El navegador bloqueó el acceso a los archivos.",
          QuotaExceededError: "No hay suficiente espacio de almacenamiento.",
        };
        setNotice(messages[error.name] ?? "No se pudo completar la operación con los archivos.");
      } else {
        setNotice(error instanceof Error ? error.message : "Ocurrió un error inesperado.");
      }
    }
    finally { setBusy(false); }
  }
  function open() {
    const picker = directoryPicker();
    if (!picker) { folderInput.current?.click(); return; }
    void run(async () => { const handle = await picker({ mode: "readwrite" }); install(await openDirectory(handle), handle); });
  }
  function save() {
    if (!project) return;
    void run(async () => {
      const picker = directoryPicker();
      const handle = directory.current ?? (picker ? await picker({ mode: "readwrite" }) : undefined);
      await saveProject(project, points, handle);
      directory.current = handle;
      setNotice(handle ? "Proyecto guardado." : "Carpeta del proyecto descargada como ZIP. Descomprímela antes de abrirla.");
    });
  }

  useEffect(() => {
    function press(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (draft || target.closest("input, textarea, [contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if ((event.metaKey || event.ctrlKey) && key === "y") { event.preventDefault(); redo(); return; }
      if ((event.metaKey || event.ctrlKey) && key === "a") { event.preventDefault(); setSelected(matches.map(p => p.id)); return; }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (key === "v") setMode("select");
      if (key === "m") setMode("move");
      if (key === "l") setMode("label");
      if (key === " " && mode === "select") { event.preventDefault(); setSpace(true); }
      if (key === "escape") setSelected([]);
      if (key === "delete" || key === "backspace") { event.preventDefault(); remove(); }
    }
    const release = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    const blur = () => setSpace(false);
    window.addEventListener("keydown", press); window.addEventListener("keyup", release); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", press); window.removeEventListener("keyup", release); window.removeEventListener("blur", blur); };
  }, [draft, mode, matches, redo, remove, undo]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? element.clientHeight : 1;
      const dx = e.deltaX * unit, dy = e.deltaY * unit;
      if (e.metaKey || e.ctrlKey) {
        const bounds = element.getBoundingClientRect();
        zoom(Math.exp(-dy * 0.002), { x: e.clientX - bounds.left, y: e.clientY - bounds.top });
      } else {
        // Line-mode or large discrete steps indicate a conventional wheel. Pixel gestures retain both axes.
        const discrete = (value: number) => Math.abs(value) >= 40 && Number.isInteger(value) && value % 10 === 0;
        const isWheel = e.deltaMode !== 0 || (dx === 0 && discrete(dy)) || (e.shiftKey && dy === 0 && discrete(dx));
        const panX = isWheel ? (e.shiftKey ? 0 : dy || dx) : dx;
        const panY = isWheel ? (e.shiftKey ? dy || dx : 0) : dy;
        setView(v => ({ ...v, x: v.x - panX, y: v.y - panY }));
      }
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoom]);

  function local(e: ReactPointerEvent | React.MouseEvent): Position {
    const bounds = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
  }
  function create(position: Position) {
    if (!project) return;
    const x = Math.floor((position.x - view.x) / view.scale), y = Math.floor((position.y - view.y) / view.scale);
    if (x < 0 || y < 0 || x >= project.width || y >= project.height) return;
    setLabel(""); setNotes(""); setDraft({ x, y });
  }
  function select(id: string, additive: boolean) {
    setSelected(previous => additive ? previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id] : [id]);
  }
  function startMarkerDrag(e: ReactPointerEvent<HTMLElement>, id: string) {
    if (activeMode !== "select" || e.button !== 0 || !project) return;
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const ids = new Set(selected.includes(id) ? selected : additive ? [...selected, id] : [id]);
    const group = points.filter(point => ids.has(point.id));
    const bounds = group.reduce((range, point) => ({
      minX: Math.max(range.minX, -point.x),
      maxX: Math.min(range.maxX, project.width - 1 - point.x),
      minY: Math.max(range.minY, -point.y),
      maxY: Math.min(range.maxY, project.height - 1 - point.y),
    }), { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity });
    markerDragRef.current = { id, ids, start: { x: e.clientX, y: e.clientY }, scale: view.scale, additive, moved: false, ...bounds };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function markerDelta(e: ReactPointerEvent<HTMLElement>, current: MarkerDrag): Position {
    return {
      x: clamp(Math.round((e.clientX - current.start.x) / current.scale), current.minX, current.maxX),
      y: clamp(Math.round((e.clientY - current.start.y) / current.scale), current.minY, current.maxY),
    };
  }

  function moveMarkerDrag(e: ReactPointerEvent<HTMLElement>) {
    const current = markerDragRef.current;
    if (!current) return;
    e.stopPropagation();
    if (!current.moved && Math.hypot(e.clientX - current.start.x, e.clientY - current.start.y) < 3) return;
    current.moved = true;
    setSelected([...current.ids]);
    setMarkerPreview({ ids: current.ids, delta: markerDelta(e, current) });
  }

  function finishMarkerDrag(e: ReactPointerEvent<HTMLElement>) {
    const current = markerDragRef.current;
    if (!current) return;
    e.stopPropagation();
    if (current.moved || Math.hypot(e.clientX - current.start.x, e.clientY - current.start.y) >= 3) {
      const delta = markerDelta(e, current);
      setSelected([...current.ids]);
      if (delta.x !== 0 || delta.y !== 0) {
        update(previous => previous.map(point => current.ids.has(point.id) ? { ...point, x: point.x + delta.x, y: point.y + delta.y } : point));
      }
    } else {
      select(current.id, current.additive);
    }
    cancelMarkerDrag();
  }

  function cancelMarkerDrag() {
    markerDragRef.current = null;
    setMarkerPreview(null);
  }
  function pointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !project || draft) return;
    const start = local(e);
    if (activeMode === "label") { create(start); return; }
    drag.current = { start, view, type: activeMode === "move" ? "pan" : "select", additive: e.shiftKey || e.metaKey || e.ctrlKey };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const end = local(e);
    if (d.type === "pan") setView({ ...d.view, x: d.view.x + end.x - d.start.x, y: d.view.y + end.y - d.start.y });
    else if (Math.hypot(end.x - d.start.x, end.y - d.start.y) > 4 || marquee) setMarquee({ start: d.start, end });
  }
  function pointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null; setMarquee(null);
    if (!d || d.type === "pan") return;
    const end = local(e);
    if (Math.hypot(end.x - d.start.x, end.y - d.start.y) <= 4) { if (!d.additive) setSelected([]); return; }
    const hits = matches.filter(p => {
      const x = view.x + p.x * view.scale, y = view.y + p.y * view.scale;
      return x >= Math.min(d.start.x, end.x) && x <= Math.max(d.start.x, end.x) && y >= Math.min(d.start.y, end.y) && y <= Math.max(d.start.y, end.y);
    }).map(p => p.id);
    setSelected(old => d.additive ? [...new Set([...old, ...hits])] : hits);
  }
  function edit(point: Point) { setLabel(point.label); setNotes(point.notes); setDraft(point); }
  function commit() {
    if (!draft || !label.trim()) return;
    const value = label.trim();
    const id = draft.id ?? crypto.randomUUID();
    update(previous => draft.id ? previous.map(p => p.id === id ? { ...p, label: value, notes } : p) : [...previous, { id, x: draft.x, y: draft.y, label: value, notes }]);
    setSelected(matchesSearch({ label: value, notes }, query) ? [id] : []);
    setDraft(null);
  }

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-muted text-foreground">
      <div ref={canvas} aria-label="Lienzo de imagen" className="absolute inset-0 overflow-hidden touch-none select-none" style={{
        cursor: activeMode === "move" ? "grab" : activeMode === "label" ? "crosshair" : "default",
        backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
        backgroundSize: "20px 20px",
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
        onPointerCancel={() => { drag.current = null; setMarquee(null); }}
        onDoubleClick={e => { if (activeMode === "select") create(local(e)); }}>
        {project && <div
          className="absolute top-0 left-0"
          style={{
            transform: `translate3d(${view.x}px, ${view.y}px, 0)`,
            width: project.width * view.scale,
            height: project.height * view.scale,
          }}
        >
          {/* The browser displays the actual imported PNG without resampling its stored coordinates. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={project.url} alt={project.file.name} draggable={false} className="absolute inset-0 size-full max-w-none pointer-events-none" />
          {displayedPoints.map(p => <div key={p.id}
            className="absolute flex -translate-x-1/2 -translate-y-1/2 pointer-events-none"
            style={{ left: `${100 * p.x / project.width}%`, top: `${100 * p.y / project.height}%` }}
          >
          <Button size="icon-xs" variant={selected.includes(p.id) ? "default" : "outline"} title={p.label} aria-label={p.label} aria-pressed={selected.includes(p.id)}
            className={activeMode === "select" ? "rounded-full pointer-events-auto cursor-grab active:cursor-grabbing" : "rounded-full pointer-events-none"}
            onPointerDown={e => startMarkerDrag(e, p.id)}
            onPointerMove={moveMarkerDrag}
            onPointerUp={finishMarkerDrag}
            onPointerCancel={cancelMarkerDrag}
            onLostPointerCapture={cancelMarkerDrag}
            onClick={e => { if (activeMode === "select" && e.detail === 0) select(p.id, e.shiftKey || e.metaKey || e.ctrlKey); }}
            onDoubleClick={e => { if (activeMode === "select") { e.stopPropagation(); edit(p); } }}><span aria-hidden="true" className="size-2 rounded-full bg-current" /></Button>
          </div>)}
        </div>}
        {marquee && <div className="absolute pointer-events-none border border-ring bg-primary/10" style={{ left: Math.min(marquee.start.x, marquee.end.x), top: Math.min(marquee.start.y, marquee.end.y), width: Math.abs(marquee.start.x - marquee.end.x), height: Math.abs(marquee.start.y - marquee.end.y) }} />}
      </div>
      <Card size="sm" className="absolute top-4 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100%-2rem)] py-0">
        <CardContent className="flex items-center gap-1 p-2 overflow-x-auto">
          <Button variant="ghost" size="icon" aria-label="Importar PNG" title="Importar PNG" disabled={busy} onClick={() => fileInput.current?.click()}><ImagePlus /></Button>
          <Button variant="ghost" size="icon" aria-label="Abrir carpeta del proyecto" title="Abrir carpeta del proyecto" disabled={busy} onClick={open}><FolderOpen /></Button>
          <Button variant="ghost" size="icon" aria-label="Guardar proyecto" title="Guardar proyecto" disabled={!project || busy} onClick={save}><Save /></Button>
          <Separator orientation="vertical" className="h-6 data-vertical:self-center" />
          <Button variant="ghost" size="icon" title="Deshacer (Ctrl/⌘ Z)" aria-label="Deshacer" disabled={!history.past.length} onClick={undo}><Undo2 /></Button>
          <Button variant="ghost" size="icon" title="Rehacer (Ctrl/⌘ Mayús Z)" aria-label="Rehacer" disabled={!history.future.length} onClick={redo}><Redo2 /></Button>
          <Separator orientation="vertical" className="h-6 data-vertical:self-center" />
          {([{ key: "select", icon: MousePointer2, name: "Seleccionar", shortcut: "V" }, { key: "move", icon: Hand, name: "Mover", shortcut: "M" }, { key: "label", icon: MapPin, name: "Etiquetar", shortcut: "L" }] as const).map(tool => (
            <Button key={tool.key} size="icon-lg" className="relative" variant={activeMode === tool.key ? "secondary" : "ghost"} aria-pressed={activeMode === tool.key} aria-label={tool.name} title={tool.name + " (" + tool.shortcut + ")"} onClick={() => { setMode(tool.key); setSpace(false); }}>
              <tool.icon />
              <span aria-hidden="true" className="pointer-events-none absolute right-0.5 bottom-0.5 text-[10px] leading-none text-muted-foreground">{tool.shortcut}</span>
            </Button>
          ))}
        </CardContent>
      </Card>
      <div className="absolute left-4 top-20 bottom-4 w-[200px] md:w-[300px] z-10 flex flex-col gap-4">
      <Card size="sm" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CardHeader>
          <CardTitle>Etiquetas</CardTitle>
          <CardDescription className="truncate">{project ? project.file.name : "Ninguna imagen abierta"}</CardDescription>
          <Input type="search" aria-label="Buscar por nombre o notas" placeholder="Buscar por nombre o notas"
            value={search} onChange={event => filterLabels(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Escape") {
                filterLabels("");
                event.currentTarget.blur();
              } else if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col min-h-0 flex-1 gap-2">
          <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{query && `${matches.length} de `}{points.length} {points.length === 1 ? "etiqueta" : "etiquetas"}{selected.length ? ` · ${selected.length} ${selected.length === 1 ? "seleccionada" : "seleccionadas"}` : ""}</span><Button size="icon-sm" variant="ghost" aria-label="Eliminar selección" title="Eliminar selección" disabled={!selected.length} onClick={remove}><Trash2 /></Button></div>
          <div ref={labelList} className="relative overflow-auto flex-1">
            {points.length === 0 && <p className="text-sm text-muted-foreground">Las etiquetas aparecerán aquí. Haz doble clic en la imagen o usa la herramienta Etiquetar.</p>}
            {points.length > 0 && !matches.length && <p className="text-sm text-muted-foreground">No hay coincidencias.</p>}
            {displayedPoints.map((p, i) => <div key={p.id} data-label-row
              className={labelDrag?.id === p.id ? "relative z-20 flex items-center gap-1 rounded-lg bg-card shadow-sm ring-1 ring-border" : labelDrag ? "relative flex items-center gap-1 transition-transform duration-150 ease-out motion-reduce:transition-none" : "relative flex items-center gap-1"}
              style={{ transform: `translateY(${previewRowOffset(i)}px)` }}>
              <Button variant="ghost" size="icon-sm" className="cursor-grab touch-none active:cursor-grabbing" aria-label={`Reordenar ${p.label}`} title="Reordenar etiqueta"
                onPointerDown={e => startLabelDrag(e, p.id, i)}
                onPointerMove={moveLabelDrag}
                onPointerUp={finishLabelDrag}
                onPointerCancel={cancelLabelDrag}
                onLostPointerCapture={cancelLabelDrag}
                onKeyDown={e => {
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    reorderLabel(p.id, i + (e.key === "ArrowUp" ? -1 : 2));
                  }
                }}><GripVertical /></Button>
              <Button variant={selected.includes(p.id) ? "secondary" : "ghost"} className="flex-1 min-w-0 h-auto justify-start text-left py-2" onClick={e => select(p.id, e.shiftKey || e.metaKey || e.ctrlKey)}
                onDoubleClick={() => {
                  const element = canvas.current;
                  if (!element) return;
                  setView(v => ({ ...v, x: (element.clientWidth + sidebarSpace(element.clientWidth)) / 2 - p.x * v.scale, y: element.clientHeight / 2 - p.y * v.scale }));
                }}>
                <span className="min-w-0 truncate">{p.label}<span className="block text-xs text-muted-foreground">{p.x}, {p.y}</span></span>
              </Button>
              <Button variant="ghost" size="icon-sm" title="Editar etiqueta" aria-label={`Editar ${p.label}`} onClick={() => edit(p)}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" title="Eliminar etiqueta" aria-label={`Eliminar ${p.label}`} onClick={() => deleteLabel(p.id)}><Trash2 /></Button>
            </div>)}
          </div>
        </CardContent>
      </Card>
      {project && <Card size="sm" className="w-full shrink-0">
        <CardHeader>
          <CardTitle>Vista previa</CardTitle>
          {previewPoint && (
            <CardDescription className="flex min-w-0 gap-1">
              <span className="truncate" title={previewPoint.label}>{previewPoint.label}</span>
              <span className="shrink-0">• {previewPoint.x}, {previewPoint.y}</span>
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          <div className="relative mx-auto aspect-square w-full max-w-[34vh] overflow-hidden rounded-md bg-muted">
            {project && previewPoint ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={project.url}
                alt={`Vista ampliada de ${previewPoint.label}`}
                draggable={false}
                className="absolute max-w-none pointer-events-none"
                style={{
                  width: `${100 * project.width / previewSize}%`,
                  height: `${100 * project.height / previewSize}%`,
                  left: `${50 - 100 * previewPoint.x / previewSize}%`,
                  top: `${50 - 100 * previewPoint.y / previewSize}%`,
                }}
              />
            ) : <div className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs text-muted-foreground">Selecciona una etiqueta.</div>}
            {previewPoint && <Crosshair aria-hidden="true" className="absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 pointer-events-none text-white drop-shadow-[0_0_1px_black]" />}
          </div>
          {previewPoint?.notes.trim() && (
            <CardDescription key={previewPoint.id} className="mt-2 max-h-20 overflow-y-auto whitespace-pre-wrap wrap-anywhere">
              {previewPoint.notes.trim()}
            </CardDescription>
          )}
        </CardContent>
      </Card>}
      </div>
      {!project && <div className="absolute inset-0 flex justify-center items-center pointer-events-none md:pl-[332px] pl-[232px] pr-4"><Card className="pointer-events-auto w-full max-w-80"><CardHeader><ImageIcon className="size-8 text-muted-foreground mb-2" /><CardTitle>Etiquetador de imágenes</CardTitle><CardDescription>Importa un PNG para marcar puntos o abre un proyecto guardado.</CardDescription></CardHeader><CardContent className="flex flex-wrap gap-2"><Button onClick={() => fileInput.current?.click()}><ImagePlus />Importar PNG</Button><Button variant="outline" onClick={open}><FolderOpen />Abrir</Button></CardContent></Card></div>}
      {notice && <Card size="sm" className="absolute top-20 right-4 z-20 max-w-sm"><CardContent className="flex items-center gap-2"><span className="text-sm" role="status">{notice}</span><Button variant="ghost" size="sm" onClick={() => setNotice("")}>Cerrar</Button></CardContent></Card>}
      <Card size="sm" className="absolute bottom-4 right-4 py-0 z-10 max-w-[calc(100%_-_248px)] md:max-w-none"><CardContent className="flex items-center gap-1 p-2 max-[420px]:gap-0 max-[420px]:p-1 overflow-x-auto"><Button variant="ghost" size="icon" className="max-[420px]:size-6" aria-label="Alejar" disabled={!project} onClick={() => zoom(1 / 1.25)}><Minus /></Button><span className="text-sm tabular-nums w-16 shrink-0 text-center max-[420px]:w-10">{new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 }).format(view.scale * 100)}%</span><Button variant="ghost" size="icon" className="max-[420px]:size-6" aria-label="Acercar" disabled={!project} onClick={() => zoom(1.25)}><Plus /></Button><Separator orientation="vertical" className="h-6 data-vertical:self-center" /><Button variant="ghost" size="icon" className="max-[420px]:size-6" title="Ajustar imagen" aria-label="Ajustar imagen" disabled={!project} onClick={() => fit()}><Maximize /></Button></CardContent></Card>
      <Dialog open={!!draft} onOpenChange={value => { if (!value) setDraft(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Editar etiqueta" : "Nueva etiqueta"}</DialogTitle>
            <DialogDescription>Punto en ({draft?.x}, {draft?.y})</DialogDescription>
          </DialogHeader>
          <form onSubmit={e => { e.preventDefault(); commit(); }} className="flex flex-col gap-4">
            <label className="grid gap-2">
              Nombre de la etiqueta
              <Input autoFocus value={label} onChange={e => setLabel(e.target.value)} />
            </label>
            <label className="grid gap-2">
              Notas
              <Textarea rows={3} placeholder="Opcional" value={notes} onChange={e => setNotes(e.target.value)} />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancelar</Button>
              <Button type="submit" disabled={!label.trim()}>{draft?.id ? "Guardar" : "Añadir etiqueta"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <input type="file" accept=".png,image/png" hidden ref={fileInput} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void run(async () => install(await loadImage(file))); }} />
      <input type="file" multiple hidden ref={node => { folderInput.current = node; node?.setAttribute("webkitdirectory", ""); }} onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void run(async () => install(await openFiles(files))); }} />
    </main>
  );
}
