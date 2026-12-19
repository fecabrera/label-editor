import { zipSync, strToU8 } from "fflate";
import { geometryBounds, isGeometry, type Geometry } from "./geometry";

export type Point = { id: string; x: number; y: number; label: string; notes: string; geometry?: Geometry; categoryId?: string };
export type Category = { id: string; name: string; color: string; visible: boolean };
export type Project = { file: File; url: string; width: number; height: number; points: Point[]; categories: Category[]; name: string };
export type Directory = FileSystemDirectoryHandle;
type DirectoryPicker = Window & { showDirectoryPicker?: (options?: { mode: "read" | "readwrite" }) => Promise<Directory> };

export function directoryPicker() {
  const picker = (window as DirectoryPicker).showDirectoryPicker;
  return picker?.bind(window);
}

export async function loadImage(file: File, points: Point[] = [], name = file.name.replace(/\.png$/i, ""), categories: Category[] = []): Promise<Project> {
  if (!/\.png$/i.test(file.name)) throw new Error("Selecciona una imagen PNG.");
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (signature.join(",") !== "137,80,78,71,13,10,26,10") throw new Error("La imagen PNG no es válida.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (points.some(p => { const b = geometryBounds(p); return p.x < 0 || p.y < 0 || p.x >= width || p.y >= height || b.left < 0 || b.top < 0 || b.right >= width || b.bottom >= height; })) throw new Error("Un punto del proyecto está fuera de la imagen.");
    return { file, url, width, height, name, points, categories };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function parseProject(file: File) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { throw new Error("El archivo project.json no contiene un JSON válido."); }
  if (!data || typeof data.image !== "string" || !Array.isArray(data.points) || !/^[^/\\]+\.png$/i.test(data.image)) throw new Error("El archivo project.json no es válido.");
  const categories: Category[] = data.categories ?? [];
  if (!Array.isArray(categories) || categories.some(category => !category || typeof category.id !== "string" || !category.id || typeof category.name !== "string" || !category.name.trim() || typeof category.color !== "string" || !/^#[0-9a-f]{6}$/i.test(category.color) || typeof category.visible !== "boolean") || new Set(categories.map(category => category.id)).size !== categories.length) {
    throw new Error("Las categorías del proyecto no son válidas.");
  }
  const categoryIds = new Set(categories.map(category => category.id));
  const points: Point[] = data.points.map((point: Partial<Point>) => {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || typeof point.label !== "string" || !point.label.trim()) throw new Error("Hay una etiqueta no válida en project.json.");
    if (point.notes !== undefined && typeof point.notes !== "string") {
      throw new Error("Las notas de cada etiqueta deben ser texto.");
    }
    if (point.geometry !== undefined && !isGeometry(point.geometry)) throw new Error("La geometría de una etiqueta no es válida.");
    if (point.categoryId !== undefined && !categoryIds.has(point.categoryId)) throw new Error("Una etiqueta tiene una categoría desconocida.");
    return { id: crypto.randomUUID(), x: point.x!, y: point.y!, label: point.label, notes: point.notes ?? "", geometry: point.geometry, categoryId: point.categoryId };
  });
  return { image: data.image as string, points, categories };
}

export async function openDirectory(directory: Directory) {
  const data = await parseProject(await (await directory.getFileHandle("project.json")).getFile());
  return loadImage(await (await directory.getFileHandle(data.image)).getFile(), data.points, directory.name, data.categories);
}

export async function openFiles(files: File[]) {
  const manifest = files.find(file => file.name === "project.json" && file.webkitRelativePath.split("/").length === 2);
  if (!manifest) throw new Error("La carpeta seleccionada debe contener project.json.");
  const data = await parseProject(manifest);
  const root = manifest.webkitRelativePath.split("/")[0];
  const image = files.find(file => file.webkitRelativePath === root + "/" + data.image);
  if (!image) throw new Error("Falta el archivo PNG vinculado.");
  return loadImage(image, data.points, root, data.categories);
}

export async function saveProject(project: Project, points: Point[], directory?: Directory, categories: Category[] = project.categories) {
  const json = JSON.stringify({ image: project.file.name, points: points.map(({ x, y, label, notes, geometry, categoryId }) => ({ x, y, label, notes, geometry, categoryId })), ...(categories.length ? { categories } : {}) }, null, 2);
  if (directory) {
    for (const [name, contents] of [[project.file.name, project.file], ["project.json", json]] as const) {
      const handle = await directory.getFileHandle(name, { create: true });
      const writer = await handle.createWritable();
      try { await writer.write(contents); await writer.close(); } catch (error) { await writer.abort().catch(() => {}); throw error; }
    }
  } else {
    const root = project.name.replace(/[\\/:*?"<>|]/g, "_") || "proyecto";
    const zipped = zipSync({ [root]: { "project.json": strToU8(json), [project.file.name]: new Uint8Array(await project.file.arrayBuffer()) } }, { level: 0 });
    const url = URL.createObjectURL(new Blob([new Uint8Array(zipped)], { type: "application/zip" }));
    const link = document.createElement("a");
    link.href = url; link.download = root + ".zip"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
