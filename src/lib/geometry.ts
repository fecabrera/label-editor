export type Position = { x: number; y: number };
export type Geometry =
  | { type: "ellipse"; radiusX: number; radiusY: number }
  | { type: "polygon"; vertices: Position[] };
export type Positioned = Position & { geometry?: Geometry };

export function geometryBounds(point: Positioned) {
  const geometry = point.geometry;
  if (geometry?.type === "ellipse") {
    return { left: point.x - geometry.radiusX, right: point.x + geometry.radiusX, top: point.y - geometry.radiusY, bottom: point.y + geometry.radiusY };
  }
  if (geometry?.type === "polygon") {
    return geometry.vertices.reduce((bounds, vertex) => ({
      left: Math.min(bounds.left, vertex.x), right: Math.max(bounds.right, vertex.x),
      top: Math.min(bounds.top, vertex.y), bottom: Math.max(bounds.bottom, vertex.y),
    }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
  }
  return { left: point.x, right: point.x, top: point.y, bottom: point.y };
}

export function polygonPosition(vertices: Position[]): Positioned {
  const geometry: Geometry = { type: "polygon", vertices };
  const bounds = geometryBounds({ x: 0, y: 0, geometry });
  return { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2, geometry };
}

export function ellipsePosition(start: Position, end: Position): Positioned {
  return {
    x: (start.x + end.x) / 2, y: (start.y + end.y) / 2,
    geometry: { type: "ellipse", radiusX: Math.abs(end.x - start.x) / 2, radiusY: Math.abs(end.y - start.y) / 2 },
  };
}

export function translateAnnotation<T extends Positioned>(point: T, delta: Position): T {
  return {
    ...point, x: point.x + delta.x, y: point.y + delta.y,
    ...(point.geometry?.type === "polygon" ? {
      geometry: { type: "polygon" as const, vertices: point.geometry.vertices.map(vertex => ({ x: vertex.x + delta.x, y: vertex.y + delta.y })) },
    } : {}),
  };
}

export function polygonHasArea(vertices: Position[]) {
  if (vertices.length < 3) return false;
  const first = vertices[0];
  const next = vertices.find(vertex => vertex.x !== first.x || vertex.y !== first.y);
  return !!next && vertices.some(vertex => (next.x - first.x) * (vertex.y - first.y) !== (next.y - first.y) * (vertex.x - first.x));
}

export function isGeometry(value: unknown): value is Geometry {
  if (!value || typeof value !== "object") return false;
  const geometry = value as Geometry;
  if (geometry.type === "ellipse") return Number.isFinite(geometry.radiusX) && geometry.radiusX > 0 && Number.isFinite(geometry.radiusY) && geometry.radiusY > 0;
  if (geometry.type === "polygon") return Array.isArray(geometry.vertices) && geometry.vertices.every(vertex => vertex && Number.isFinite(vertex.x) && Number.isFinite(vertex.y)) && polygonHasArea(geometry.vertices);
  return false;
}
