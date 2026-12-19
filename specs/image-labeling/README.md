# Image labeling specification

## Architecture

Next.js App Router and React client component use local state. UI controls are generated shadcn/ui components with the default neutral theme, locally bundled Outfit font, and Lucide icons. Image files are represented by browser object URLs and decoded using the native image decoder. All file operations are local to the client.

## Project format

A folder contains project.json and a sibling PNG file. For example:

```json
{
  "image": "slide.png",
  "points": [
    { "x": 123, "y": 456, "label": "Eritrocito", "notes": "Confianza alta" }
  ]
}
```

Each point accepts an optional multiline string in `notes`. Missing notes default to an empty string. The edit dialog commits the label and notes together as one undoable operation.

Coordinates are zero-based source image pixels, measured from the upper-left. Creation floors the inverse screen transform to an integer pixel. Loading validates the image reference, PNG signature, finite coordinates, labels and image bounds. Runtime IDs support selection and history and are generated on load.

The File System Access API implements direct folder open and save where available. Folder input supports browsers without directory handles. ZIP export preserves the PNG bytes and manifest in a project folder for browsers lacking direct folder writing. Native browser PNG size and memory limits apply.

## Interaction

The camera is a translation and uniform scale. The image and point markers share a single translated layer. The layer dimensions follow the camera scale, and each marker is anchored by its original image coordinates as a percentage of the layer dimensions. Markers keep a constant on-screen size while panning and zooming. Selection supports individual, additive and marquee selection. Move drags the camera, and Label opens a dialog at the clicked point. Space temporarily overrides Select with Move and resets on release or loss of focus. Wheel zoom anchors the cursor. Conventional wheel detection is heuristic because WheelEvent has no hardware type. The bottom-right controls provide deterministic zoom and fit. The preview below the sidebar, using the same width, uses the original image URL and a clipped square centered on the last selected point. The crop spans up to 100 source pixels per side, independently of camera zoom. During a marker drag, the preview follows the temporary coordinates. The sidebar and preview share a responsive-width column. The preview crop stays square and uses a height limit to preserve room for the scrollable label list.

History captures immutable point-array snapshots for add, edit, delete, reorder and canvas movement. Selection and camera position are transient. The sidebar is synchronized with the active point array and displays preview coordinates during marker dragging. A single row click selects the point without changing the camera; a double-click centers it in the visible canvas. In Select mode, dragging a selected marker moves the group by a shared integer source-pixel delta. Dragging an unselected marker moves that marker, or adds it to the group when a selection modifier is held. The group delta is bounded by the image edges and committed as one history entry on release. Each row has a drag handle and edit and delete actions. The handle uses pointer capture to track an insertion slot, animates the surrounding rows during dragging, and supports arrow keys for accessible reordering. The manifest preserves point-array order. Canvas markers are unnumbered and remain anchored to source coordinates. Opening or importing resets camera, history and selection.

The preview shows the label name and live pixel coordinates above the image, separated by a bullet. Optional multiline notes appear below the image.

## Label search

The sidebar and canvas share a case-insensitive substring filter over label names and notes. Search ignores vowel accents and preserves ñ. Filtering clears hidden selections. Select-all and rectangle selection apply to matches. Reordering changes only the positions occupied by matches. Saving serializes the full point array. Opening a project resets the query.

## Region annotations and categories

The existing `points` array remains the annotation list. A point with no geometry is a point marker. A region stores an optional `geometry` object. Ellipses use `{"type":"ellipse","radiusX":30,"radiusY":15}` with their center in x and y. Polygons use `{"type":"polygon","vertices":[{"x":10,"y":10},{"x":80,"y":10},{"x":40,"y":60}]}` with absolute source-pixel vertices. The polygon center is the center of its bounding box. Every annotation retains its existing coordinates, label and notes. Optional `categoryId` references a project category.

The manifest may include a `categories` array of objects containing `id`, `name`, `color` (six-digit hexadecimal), and `visible` (boolean). The loader validates geometries, bounds and references. Missing geometry and categories are supported. The saver omits undefined optional fields.

Regions render in a source-coordinate SVG overlay. Non-scaling strokes maintain screen-space outline thickness. Pointer capture supports translation and geometry handle editing. Polygon drafts use source coordinates and finish with Enter or a click on the first vertex. Ellipse drafts use opposite corners. A single selected region exposes its vertices or radius handles. History snapshots include both categories and annotations. Category deletion removes references but retains annotations. Category visibility and filtering prevent hidden annotations from being included in new selections. Global display options are local to the editor session.
