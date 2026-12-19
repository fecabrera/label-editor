"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ImagePlus, FolderOpen, Save, Undo2, Redo2, MousePointer2, Hand, MapPin, Minus, Plus, Maximize, Trash2, Pencil, ImageIcon, GripVertical, Crosshair, Circle, Pentagon, Layers, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { directoryPicker, loadImage, openDirectory, openFiles, saveProject, type Point, type Project, type Directory, type Category } from "@/lib/project";

import { ellipsePosition, geometryBounds, polygonHasArea, polygonPosition, translateAnnotation, type Positioned } from "@/lib/geometry";

type Mode = "select" | "move" | "label" | "ellipse" | "polygon";
type DisplayMode = "image" | "regions" | "labels";
type View = { x: number; y: number; scale: number };
type Position = { x: number; y: number };
type Snapshot = { points: Point[]; categories: Category[] };
type History = { past: Snapshot[]; present: Snapshot; future: Snapshot[] };
type Drag = { start: Position; view: View; type: "pan" | "select" | "ellipse"; additive: boolean };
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
const emptyHistory: History = { past: [], present: { points: [], categories: [] }, future: [] };
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const sidebarSpace = (width: number) => width >= 768 ? 332 : 232;

function normalizeSearch(text: string) {
  return text.trim().toLocaleLowerCase("es-CL").normalize("NFD").replace(/[\u0300-\u0301\u0308]/g, "");
}

function matchesSearch(point: Pick<Point, "label" | "notes">, query: string) {
  return !query || normalizeSearch(point.label).includes(query) || normalizeSearch(point.notes).includes(query);
}

type RegionShapeProps = React.SVGProps<SVGEllipseElement> & React.SVGProps<SVGPolygonElement> & { point: Positioned };

function RegionShape({ point, ...props }: RegionShapeProps) {
  const geometry = point.geometry;
  if (geometry?.type === "ellipse") return <ellipse cx={point.x} cy={point.y} rx={geometry.radiusX} ry={geometry.radiusY} {...props} />;
  if (geometry?.type === "polygon") return <polygon points={geometry.vertices.map(vertex => `${vertex.x},${vertex.y}`).join(" ")} {...props} />;
  return null;
}

export default function Home() {
  const [project, setProject] = useState<Project | null>(null);
  const [history, setHistory] = useState<History>(emptyHistory);
  const [mode, setMode] = useState<Mode>("select");
  const [display, setDisplay] = useState<DisplayMode>("regions");
  const [fillOpacity, setFillOpacity] = useState(25);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [categoryDraft, setCategoryDraft] = useState({ name: "", color: "#16a34a" });
  const [polygon, setPolygon] = useState<Position[]>([]);
  const [drawCursor, setDrawCursor] = useState<Position | null>(null);
  const [ellipseDraft, setEllipseDraft] = useState<Positioned | null>(null);
  const [shapePreview, setShapePreview] = useState<Point | null>(null);
  const shapeDrag = useRef<{ point: Point; handle: number } | null>(null);
  const [space, setSpace] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [marquee, setMarquee] = useState<{ start: Position; end: Position } | null>(null);
  const [draft, setDraft] = useState<(Positioned & { id?: string }) | null>(null);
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
  const { points, categories } = history.present;
  const query = normalizeSearch(search);
  const categoryMap = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);
  const matches = useMemo(() => points.filter(point => matchesSearch(point, query) && (!point.categoryId || categoryMap.get(point.categoryId)?.visible !== false)), [points, query, categoryMap]);
  const displayedPoints = matches.map(point => {
    if (shapePreview?.id === point.id) return shapePreview;
    return markerPreview?.ids.has(point.id) ? translateAnnotation(point, markerPreview.delta) : point;
  });
  const previewPoint = displayedPoints.find(point => point.id === selected.at(-1));
  const previewSize = project ? Math.min(project.width, project.height, Math.max(100, previewPoint?.geometry ? (() => {
    const bounds = geometryBounds(previewPoint);
    return Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top) * 1.25;
  })() : 100)) : 100;
  const annotationColor = (point: Point) => point.categoryId ? categoryMap.get(point.categoryId)?.color ?? "#64748b" : "#64748b";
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
    setHistory(h => ({ past: [...h.past, h.present], present: { ...h.present, points: fn(h.present.points) }, future: [] }));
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

  function updateCategories(next: Category[], removedId?: string) {
    setHistory(h => ({
      past: [...h.past, h.present],
      present: {
        categories: next,
        points: removedId ? h.present.points.map(point => point.categoryId === removedId ? { ...point, categoryId: undefined } : point) : h.present.points,
      },
      future: [],
    }));
    const hidden = new Set(next.filter(category => !category.visible).map(category => category.id));
    const visible = new Set(points.filter(point => !point.categoryId || !hidden.has(point.categoryId)).map(point => point.id));
    setSelected(ids => ids.filter(id => visible.has(id)));
  }

  function changeCategory(id: string, patch: Partial<Category>) {
    updateCategories(categories.map(category => category.id === id ? { ...category, ...patch } : category));
  }

  function assignCategory(id: string) {
    update(previous => previous.map(point => selected.includes(point.id) ? { ...point, categoryId: id || undefined } : point));
    if (id && categoryMap.get(id)?.visible === false) setSelected([]);
  }

  function clearDrawing() {
    setPolygon([]);
    setDrawCursor(null);
    setEllipseDraft(null);
    drag.current = null;
  }

  function chooseMode(next: Mode) {
    clearDrawing();
    setMode(next);
    setSpace(false);
    if (next === "ellipse" || next === "polygon" || next === "label") setDisplay(current => current === "image" ? "regions" : current);
  }

  function finishPolygon() {
    if (!polygonHasArea(polygon)) return;
    startAnnotation(polygonPosition(polygon));
    clearDrawing();
  }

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
    const visible = new Set(points.filter(point => matchesSearch(point, nextQuery) && (!point.categoryId || categoryMap.get(point.categoryId)?.visible !== false)).map(point => point.id));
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

  function startLabelDrag(e: ReactPointerEvent<HTMLElement | SVGElement>, id: string, index: number) {
    const row = e.currentTarget.closest<HTMLElement>("[data-label-row]");
    const list = labelList.current;
    if (e.button !== 0 || !row || !list) return;
    const next = { id, index, slot: index, startY: e.clientY, scrollTop: list.scrollTop, height: row.offsetHeight, offsetY: 0 };
    labelDragRef.current = next;
    setLabelDrag(next);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function moveLabelDrag(e: ReactPointerEvent<HTMLElement | SVGElement>) {
    const current = labelDragRef.current;
    if (!current) return;
    const slot = labelDropSlot(e.clientY);
    const list = labelList.current;
    if (!list) return;
    const next = { ...current, slot, offsetY: e.clientY - current.startY + list.scrollTop - current.scrollTop };
    labelDragRef.current = next;
    setLabelDrag(next);
  }

  function finishLabelDrag(e: ReactPointerEvent<HTMLElement | SVGElement>) {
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
    clearDrawing();
    setDisplay("regions");
    setFillOpacity(25);
    setCategoryId("");
    setProject(image); setHistory({ ...emptyHistory, present: { points: image.points, categories: image.categories } }); setSelected([]); setMode("select"); setSpace(false);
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
      await saveProject(project, points, handle, categories);
      directory.current = handle;
      setNotice(handle ? "Proyecto guardado." : "Carpeta del proyecto descargada como ZIP. Descomprímela antes de abrirla.");
    });
  }

  useEffect(() => {
    function press(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (draft || settingsOpen || target.closest("input, textarea, select, [contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
      if ((event.metaKey || event.ctrlKey) && key === "y") { event.preventDefault(); redo(); return; }
      if ((event.metaKey || event.ctrlKey) && key === "a") { event.preventDefault(); setSelected(matches.map(p => p.id)); return; }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (key === "v" || key === "m" || key === "l" || key === "e" || key === "p") {
        setPolygon([]); setDrawCursor(null); setEllipseDraft(null); drag.current = null;
        setMode(({ v: "select", m: "move", l: "label", e: "ellipse", p: "polygon" } as const)[key]);
        if (key === "l" || key === "e" || key === "p") setDisplay(current => current === "image" ? "regions" : current);
      }
      if (key === "enter" && mode === "polygon" && polygonHasArea(polygon)) {
        event.preventDefault();
        setLabel(""); setNotes(""); setCategoryId(""); setDraft(polygonPosition(polygon));
        setPolygon([]); setDrawCursor(null);
        return;
      }
      if (key === " " && mode === "select") { event.preventDefault(); setSpace(true); }
      if (key === "escape") { setSelected([]); setPolygon([]); setDrawCursor(null); setEllipseDraft(null); drag.current = null; }
      if (key === "delete" || key === "backspace") { event.preventDefault(); remove(); }
    }
    const release = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    const blur = () => setSpace(false);
    window.addEventListener("keydown", press); window.addEventListener("keyup", release); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", press); window.removeEventListener("keyup", release); window.removeEventListener("blur", blur); };
  }, [draft, mode, matches, redo, remove, undo, polygon, settingsOpen]);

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
  function sourcePosition(position: Position, bounded = false): Position | null {
    if (!project) return null;
    const x = Math.floor((position.x - view.x) / view.scale), y = Math.floor((position.y - view.y) / view.scale);
    if (bounded) return { x: clamp(x, 0, project.width - 1), y: clamp(y, 0, project.height - 1) };
    return x >= 0 && y >= 0 && x < project.width && y < project.height ? { x, y } : null;
  }

  function startAnnotation(position: Positioned) {
    setLabel(""); setNotes(""); setCategoryId(""); setDraft(position);
  }

  function create(position: Position) {
    const source = sourcePosition(position);
    if (source) startAnnotation(source);
  }
  function select(id: string, additive: boolean) {
    setSelected(previous => additive ? previous.includes(id) ? previous.filter(value => value !== id) : [...previous, id] : [id]);
  }
  function startMarkerDrag(e: ReactPointerEvent<HTMLElement | SVGElement>, id: string) {
    if (activeMode !== "select" || e.button !== 0 || !project) return;
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const ids = new Set(selected.includes(id) ? selected : additive ? [...selected, id] : [id]);
    const group = points.filter(point => ids.has(point.id));
    const bounds = group.reduce((range, point) => {
      const b = geometryBounds(point);
      return { minX: Math.max(range.minX, -b.left), maxX: Math.min(range.maxX, project.width - 1 - b.right),
        minY: Math.max(range.minY, -b.top), maxY: Math.min(range.maxY, project.height - 1 - b.bottom) };
    }, { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity });
    markerDragRef.current = { id, ids, start: { x: e.clientX, y: e.clientY }, scale: view.scale, additive, moved: false, ...bounds };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function markerDelta(e: ReactPointerEvent<HTMLElement | SVGElement>, current: MarkerDrag): Position {
    return {
      x: clamp(Math.round((e.clientX - current.start.x) / current.scale), current.minX, current.maxX),
      y: clamp(Math.round((e.clientY - current.start.y) / current.scale), current.minY, current.maxY),
    };
  }

  function moveMarkerDrag(e: ReactPointerEvent<HTMLElement | SVGElement>) {
    const current = markerDragRef.current;
    if (!current) return;
    e.stopPropagation();
    if (!current.moved && Math.hypot(e.clientX - current.start.x, e.clientY - current.start.y) < 3) return;
    current.moved = true;
    setSelected([...current.ids]);
    setMarkerPreview({ ids: current.ids, delta: markerDelta(e, current) });
  }

  function finishMarkerDrag(e: ReactPointerEvent<HTMLElement | SVGElement>) {
    const current = markerDragRef.current;
    if (!current) return;
    e.stopPropagation();
    if (current.moved || Math.hypot(e.clientX - current.start.x, e.clientY - current.start.y) >= 3) {
      const delta = markerDelta(e, current);
      setSelected([...current.ids]);
      if (delta.x !== 0 || delta.y !== 0) {
        update(previous => previous.map(point => current.ids.has(point.id) ? translateAnnotation(point, delta) : point));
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
    if (activeMode === "polygon") {
      const position = sourcePosition(start);
      if (!position) return;
      if (polygon.length >= 3 && Math.hypot(position.x - polygon[0].x, position.y - polygon[0].y) * view.scale <= 10) {
        finishPolygon(); return;
      }
      const previous = polygon.at(-1);
      if (!previous || previous.x !== position.x || previous.y !== position.y) setPolygon(vertices => [...vertices, position]);
      return;
    }
    if (activeMode === "ellipse") {
      const source = sourcePosition(start);
      if (!source) return;
      drag.current = { start: source, view, type: "ellipse", additive: false };
      setEllipseDraft(ellipsePosition(source, source));
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    drag.current = { start, view, type: activeMode === "move" ? "pan" : "select", additive: e.shiftKey || e.metaKey || e.ctrlKey };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (activeMode === "polygon") setDrawCursor(sourcePosition(local(e), true));
    const d = drag.current;
    if (!d) return;
    if (d.type === "ellipse") {
      const end = sourcePosition(local(e), true);
      if (end) setEllipseDraft(ellipsePosition(d.start, end));
      return;
    }
    const end = local(e);
    if (d.type === "pan") setView({ ...d.view, x: d.view.x + end.x - d.start.x, y: d.view.y + end.y - d.start.y });
    else if (Math.hypot(end.x - d.start.x, end.y - d.start.y) > 4 || marquee) setMarquee({ start: d.start, end });
  }
  function pointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    drag.current = null; setMarquee(null);
    if (!d || d.type === "pan") return;
    if (d.type === "ellipse") {
      const end = sourcePosition(local(e), true);
      setEllipseDraft(null);
      if (!end) return;
      const position = ellipsePosition(d.start, end);
      if (position.geometry?.type === "ellipse" && position.geometry.radiusX > 0 && position.geometry.radiusY > 0) startAnnotation(position);
      return;
    }
    const end = local(e);
    if (Math.hypot(end.x - d.start.x, end.y - d.start.y) <= 4) { if (!d.additive) setSelected([]); return; }
    const hits = matches.filter(p => {
      const x = view.x + p.x * view.scale, y = view.y + p.y * view.scale;
      return x >= Math.min(d.start.x, end.x) && x <= Math.max(d.start.x, end.x) && y >= Math.min(d.start.y, end.y) && y <= Math.max(d.start.y, end.y);
    }).map(p => p.id);
    setSelected(old => d.additive ? [...new Set([...old, ...hits])] : hits);
  }
  function shapeHandles(point: Point): Position[] {
    const geometry = point.geometry;
    if (geometry?.type === "polygon") return geometry.vertices;
    if (geometry?.type === "ellipse") return [
      { x: point.x + geometry.radiusX, y: point.y },
      { x: point.x, y: point.y + geometry.radiusY },
    ];
    return [];
  }

  function changeShape(e: ReactPointerEvent<SVGCircleElement>): Point | null {
    const current = shapeDrag.current;
    const position = sourcePosition(local(e), true);
    if (!current || !position || !project) return null;
    const point = current.point;
    const geometry = point.geometry;
    if (geometry?.type === "polygon") {
      const vertices = geometry.vertices.map((vertex, index) => index === current.handle ? position : vertex);
      return polygonHasArea(vertices) ? { ...point, ...polygonPosition(vertices) } : null;
    }
    if (geometry?.type === "ellipse") {
      const radiusX = Math.min(Math.abs(position.x - point.x), point.x, project.width - 1 - point.x);
      const radiusY = Math.min(Math.abs(position.y - point.y), point.y, project.height - 1 - point.y);
      const next = { ...geometry, ...(current.handle === 0 ? { radiusX } : { radiusY }) };
      return next.radiusX > 0 && next.radiusY > 0 ? { ...point, geometry: next } : null;
    }
    return null;
  }

  function endShapeDrag(e: ReactPointerEvent<SVGCircleElement>) {
    const next = changeShape(e);
    if (next && JSON.stringify(next.geometry) !== JSON.stringify(shapeDrag.current?.point.geometry)) update(previous => previous.map(point => point.id === next.id ? next : point));
    shapeDrag.current = null;
    setShapePreview(null);
    e.stopPropagation();
  }

  function edit(point: Point) { setLabel(point.label); setNotes(point.notes); setCategoryId(point.categoryId ?? ""); setDraft(point); }
  function commit() {
    if (!draft || !label.trim()) return;
    const value = label.trim();
    const id = draft.id ?? crypto.randomUUID();
    update(previous => draft.id ? previous.map(p => p.id === id ? { ...p, label: value, notes, categoryId: categoryId || undefined } : p) : [...previous, { id, x: draft.x, y: draft.y, geometry: draft.geometry, label: value, notes, categoryId: categoryId || undefined }]);
    setSelected(matchesSearch({ label: value, notes }, query) && (!categoryId || categoryMap.get(categoryId)?.visible !== false) ? [id] : []);
    setDraft(null);
  }

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-muted text-foreground">
      <div ref={canvas} aria-label="Lienzo de imagen" className="absolute inset-0 overflow-hidden touch-none select-none" style={{
        cursor: activeMode === "move" ? "grab" : (activeMode === "label" || activeMode === "ellipse" || activeMode === "polygon") ? "crosshair" : "default",
        backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
        backgroundSize: "20px 20px",
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
        onPointerCancel={() => { drag.current = null; setMarquee(null); setEllipseDraft(null); }}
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
          <svg className="absolute inset-0 size-full pointer-events-none" viewBox={`0 0 ${project.width} ${project.height}`} aria-label="Regiones anotadas">
            {display !== "image" && displayedPoints.filter(p => p.geometry).map(p => (
              <g key={p.id} aria-label={p.label}>
                <RegionShape point={p} fill={annotationColor(p)} fillOpacity={fillOpacity / 100} stroke={annotationColor(p)}
                  strokeWidth={selected.includes(p.id) ? 3 : 2} vectorEffect="non-scaling-stroke"
                  onPointerDown={e => startMarkerDrag(e, p.id)} onPointerMove={moveMarkerDrag}
                  onPointerUp={finishMarkerDrag} onPointerCancel={cancelMarkerDrag} onLostPointerCapture={cancelMarkerDrag}
                  onDoubleClick={e => { if (activeMode === "select") { e.stopPropagation(); edit(p); } }}
                  style={{ pointerEvents: activeMode === "select" ? "all" : "none", cursor: activeMode === "select" ? "grab" : undefined }}
                />
              </g>
            ))}
            {display !== "image" && activeMode === "select" && selected.length === 1 && previewPoint?.geometry && shapeHandles(previewPoint).map((position, index) => (
              <circle key={index} cx={position.x} cy={position.y} r={5 / view.scale} fill="white" stroke={annotationColor(previewPoint)} strokeWidth={2} vectorEffect="non-scaling-stroke"
                style={{ pointerEvents: "all", cursor: "crosshair" }}
                onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); shapeDrag.current = { point: previewPoint, handle: index }; e.currentTarget.setPointerCapture(e.pointerId); }}
                onPointerMove={e => { if (shapeDrag.current) { e.stopPropagation(); setShapePreview(changeShape(e)); } }}
                onPointerUp={endShapeDrag}
                onPointerCancel={() => { shapeDrag.current = null; setShapePreview(null); }}
                onLostPointerCapture={() => { shapeDrag.current = null; setShapePreview(null); }}
              />
            ))}
            {ellipseDraft && <RegionShape point={ellipseDraft} fill="#16a34a" fillOpacity={fillOpacity / 100} stroke="#16a34a" strokeWidth={2} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />}
            {polygon.length > 0 && <>
              <polyline points={[...polygon, ...(drawCursor ? [drawCursor] : [])].map(p => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#16a34a" strokeWidth={2} vectorEffect="non-scaling-stroke" />
              {polygon.map((p, index) => <circle key={index} cx={p.x} cy={p.y} r={(index === 0 ? 6 : 3) / view.scale} fill="white" stroke="#16a34a" strokeWidth={2} vectorEffect="non-scaling-stroke" />)}
            </>}
          </svg>
          {display === "labels" && displayedPoints.map(p => {
            const bounds = geometryBounds(p);
            const color = annotationColor(p);
            return <div key={p.id} className="absolute -translate-x-1/2 -translate-y-full pointer-events-none max-w-52 truncate rounded-sm px-1.5 py-0.5 text-xs font-medium text-white shadow-sm" style={{ left: `${100 * p.x / project.width}%`, top: `${100 * bounds.top / project.height}%`, backgroundColor: color }}>{p.label}</div>;
          })}
          {display !== "image" && displayedPoints.filter(p => !p.geometry).map(p => <div key={p.id}
            className="absolute flex -translate-x-1/2 -translate-y-1/2 pointer-events-none"
            style={{ left: `${100 * p.x / project.width}%`, top: `${100 * p.y / project.height}%` }}
          >
          <Button size="icon-xs" variant={selected.includes(p.id) ? "default" : "outline"} title={p.label} aria-label={p.label} aria-pressed={selected.includes(p.id)} style={p.categoryId ? { color: annotationColor(p), borderColor: annotationColor(p) } : undefined}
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
          {([{ key: "select", icon: MousePointer2, name: "Seleccionar", shortcut: "V" }, { key: "move", icon: Hand, name: "Mover", shortcut: "M" }, { key: "label", icon: MapPin, name: "Punto", shortcut: "L" }, { key: "ellipse", icon: Circle, name: "Elipse", shortcut: "E" }, { key: "polygon", icon: Pentagon, name: "Polígono", shortcut: "P" }] as const).map(tool => (
            <Button key={tool.key} size="icon-lg" className="relative" variant={activeMode === tool.key ? "secondary" : "ghost"} aria-pressed={activeMode === tool.key} aria-label={tool.name} title={tool.name + " (" + tool.shortcut + ")"} onClick={() => chooseMode(tool.key)}>
              <tool.icon />
              <span aria-hidden="true" className="pointer-events-none absolute right-0.5 bottom-0.5 text-[10px] leading-none text-muted-foreground">{tool.shortcut}</span>
            </Button>
          ))}
          <Separator orientation="vertical" className="h-6 data-vertical:self-center" />
          <Button variant="ghost" size="icon" title="Categorías y visualización" aria-label="Categorías y visualización" onClick={() => setSettingsOpen(true)}><Layers /></Button>
        </CardContent>
      </Card>
      {polygon.length > 0 && <Card size="sm" className="absolute top-20 right-4 z-10">
        <CardContent className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{polygon.length} vértices</span>
          <Button size="sm" variant="outline" onClick={() => setPolygon(vertices => vertices.slice(0, -1))}>Quitar último</Button>
          <Button size="sm" onClick={finishPolygon} disabled={!polygonHasArea(polygon)}>Cerrar polígono</Button>
          <Button size="sm" variant="ghost" onClick={clearDrawing}>Cancelar</Button>
        </CardContent>
      </Card>}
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
          <div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{matches.length !== points.length && `${matches.length} de `}{points.length} {points.length === 1 ? "etiqueta" : "etiquetas"}{selected.length ? ` · ${selected.length} ${selected.length === 1 ? "seleccionada" : "seleccionadas"}` : ""}</span><Button size="icon-sm" variant="ghost" aria-label="Eliminar selección" title="Eliminar selección" disabled={!selected.length} onClick={remove}><Trash2 /></Button></div>
          <div ref={labelList} className="relative overflow-auto flex-1">
            {points.length === 0 && <p className="text-sm text-muted-foreground">Las etiquetas aparecerán aquí. Haz doble clic en la imagen o usa una herramienta de anotación.</p>}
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
                <span className="min-w-0 truncate">{p.label}<span className="block truncate text-xs text-muted-foreground">{p.categoryId && <span style={{ color: annotationColor(p) }}>● {categoryMap.get(p.categoryId)?.name} • </span>}{p.x}, {p.y}</span></span>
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
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Categorías y visualización</DialogTitle>
            <DialogDescription>Controla las anotaciones del lienzo.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <label className="grid gap-1 text-sm">Mostrar
              <select value={display} onChange={e => setDisplay(e.target.value as DisplayMode)} className="h-9 rounded-md border border-input bg-background px-2">
                <option value="image">Solo imagen</option>
                <option value="regions">Anotaciones</option>
                <option value="labels">Anotaciones con nombres</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">Opacidad del relleno ({fillOpacity}%)
              <Input type="range" min={0} max={80} value={fillOpacity} onChange={e => setFillOpacity(Number(e.target.value))} />
            </label>
          </div>
          <Separator />
          <div className="grid gap-2">
            <h3 className="font-medium text-sm">Categorías</h3>
            {!categories.length && <p className="text-sm text-muted-foreground">Aún no hay categorías.</p>}
            {categories.map(category => (
              <div key={category.id} className="flex items-center gap-2">
                <Button size="icon-sm" variant="ghost" aria-label={category.visible ? `Ocultar ${category.name}` : `Mostrar ${category.name}`} onClick={() => changeCategory(category.id, { visible: !category.visible })}>{category.visible ? <Eye /> : <EyeOff />}</Button>
                <Input type="color" aria-label={`Color de ${category.name}`} className="w-10 shrink-0 p-1" value={category.color} onChange={e => changeCategory(category.id, { color: e.target.value })} />
                <Input aria-label={`Nombre de ${category.name}`} key={category.id + category.name} defaultValue={category.name} onBlur={e => {
                  const name = e.target.value.trim();
                  if (name && name !== category.name) changeCategory(category.id, { name });
                  else e.target.value = category.name;
                }} />
                <Button size="icon-sm" variant="ghost" aria-label={`Eliminar categoría ${category.name}`} onClick={() => updateCategories(categories.filter(c => c.id !== category.id), category.id)}><Trash2 /></Button>
              </div>
            ))}
            <form className="flex items-center gap-2" onSubmit={e => {
              e.preventDefault();
              const name = categoryDraft.name.trim();
              if (!name) return;
              updateCategories([...categories, { ...categoryDraft, name, id: crypto.randomUUID(), visible: true }]);
              setCategoryDraft({ name: "", color: "#16a34a" });
            }}>
              <Input type="color" aria-label="Color de la categoría nueva" className="w-10 shrink-0 p-1" value={categoryDraft.color} onChange={e => setCategoryDraft(current => ({ ...current, color: e.target.value }))} />
              <Input placeholder="Nueva categoría" aria-label="Nueva categoría" value={categoryDraft.name} onChange={e => setCategoryDraft(current => ({ ...current, name: e.target.value }))} />
              <Button type="submit" size="sm" disabled={!categoryDraft.name.trim() || !project}>Añadir</Button>
            </form>
            {selected.length > 0 && <label className="grid gap-1 text-sm">Asignar categoría a la selección
              <select className="h-9 rounded-md border border-input bg-background px-2" value="" onChange={e => { if (e.target.value) assignCategory(e.target.value === "none" ? "" : e.target.value); }}>
                <option value="">Elegir categoría</option><option value="none">Sin categoría</option>
                {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>}
          </div>
          <DialogFooter><Button onClick={() => setSettingsOpen(false)}>Cerrar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!draft} onOpenChange={value => { if (!value) setDraft(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Editar etiqueta" : "Nueva etiqueta"}</DialogTitle>
            <DialogDescription>{draft?.geometry?.type === "polygon" ? "Polígono" : draft?.geometry?.type === "ellipse" ? "Elipse" : "Punto"} ({draft?.x}, {draft?.y})</DialogDescription>
          </DialogHeader>
          <form onSubmit={e => { e.preventDefault(); commit(); }} className="flex flex-col gap-4">
            <label className="grid gap-2">
              Nombre de la etiqueta
              <Input autoFocus value={label} onChange={e => setLabel(e.target.value)} />
            </label>
            <label className="grid gap-2">
              Categoría
              <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={categoryId} onChange={e => {
                const id = e.target.value;
                setCategoryId(id);
                if (!label.trim() && id) setLabel(categoryMap.get(id)?.name ?? "");
              }}>
                <option value="">Sin categoría</option>
                {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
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
