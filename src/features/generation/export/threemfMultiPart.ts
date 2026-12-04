import type { BBox, IndexedMesh, ThreeMFOptions, ThreeMFPlacement } from './threemfTypes';
import { validateMeshData } from './validation';
import {
  centeringTranslation,
  computeBBox,
  deduplicateVertices,
  mergeBBoxes,
} from './threemfGeometry';
import { buildPlateEntries, FILAMENT_PAINT_CODES } from './threemfColor';
import { buildMetadataXml, buildObjectXml, formatFloat, openModelElement } from './threemfXml';
import { packageFiles } from './threemfPackage';
import { escapeXml } from './xmlEscape';

export interface ThreeMFPart {
  readonly name: string;
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  /** One-based slicer filament number. On a tool changer that is the toolhead. */
  readonly extruder: number;
}

/**
 * One printed piece made of several solid bodies, each printed by one filament.
 *
 * The bodies are written as the parts of a single slicer object. As separate
 * objects the slicer drops each one to the bed and arranges them apart, so the
 * piece stops being a piece.
 */
export interface ThreeMFPiece {
  readonly name: string;
  /** The first part's filament becomes the object's own, shown for the piece as a whole. */
  readonly parts: readonly ThreeMFPart[];
  /**
   * Keep every piece of a file on plate 0. The desktop slicers move a plain
   * file's pieces onto the bed centre as one group, so pieces written for a
   * second plate land across the first plate's edges.
   */
  readonly placement?: ThreeMFPlacement;
}

export interface ThreeMFMultiPartOptions extends ThreeMFOptions {
  readonly bedCenter?: { readonly x: number; readonly y: number };
  /**
   * Also write each part's filament as a paint code on every triangle, for a
   * slicer that does not read part settings. Off by default: BambuStudio and
   * OrcaSlicer let paint override a part's filament, so a painted file ignores
   * a filament the user reassigns in the slicer, and paint needs the project
   * to hold that many filaments already.
   */
  readonly paintParts?: boolean;
  /**
   * One-based filament numbers in the order the first layer prints them. It
   * must name every filament the pieces use.
   *
   * Left out, the slicers rank each filament by its smallest first-layer island
   * and print the largest first. Fine detail then prints after the body around
   * it, into a slot that body has already squeezed out of shape. Listing the
   * detail filaments before the surrounding one lays them on bare bed.
   */
  readonly firstLayerOrder?: readonly number[];
}

interface ResolvedPart {
  readonly objectId: number;
  readonly name: string;
  readonly extruder: number;
  readonly mesh: IndexedMesh;
}

interface ResolvedPiece {
  readonly objectId: number;
  readonly name: string;
  readonly parts: readonly ResolvedPart[];
  readonly placement?: ThreeMFPlacement;
  readonly bbox: BBox | null;
}

const MAX_EXTRUDER = FILAMENT_PAINT_CODES.length - 1;
const IDENTITY_MATRIX = '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1';

export function build3MFMultiPartBuffer(
  pieces: readonly ThreeMFPiece[],
  options: ThreeMFMultiPartOptions
): Uint8Array {
  const resolved = resolvePieces(pieces);
  return packageFiles(
    buildMultiPartModelXML(resolved, options),
    options.thumbnail,
    buildMultiPartModelSettings(resolved, options.firstLayerOrder)
  );
}

/**
 * The plate setting holds every filament from 1 to a count, each once: the
 * slicer pads a shorter list by position, which repeats a number unless the
 * list is already such a run. Filaments the caller left out print nothing from
 * this file, and go first so the caller's last filament stays last.
 */
function completeFirstLayerOrder(
  pieces: readonly ResolvedPiece[],
  order: readonly number[]
): readonly number[] {
  const listed = new Set(order);
  if (listed.size !== order.length) {
    throw new Error('3MF multi-part: the first layer order repeats a filament');
  }
  for (const filament of order) {
    if (!Number.isInteger(filament) || filament < 1 || filament > MAX_EXTRUDER) {
      throw new Error(
        `3MF multi-part: the first layer order has filament ${filament}, outside 1 to ${MAX_EXTRUDER}`
      );
    }
  }
  for (const piece of pieces) {
    for (const part of piece.parts) {
      if (!listed.has(part.extruder)) {
        throw new Error(
          `3MF multi-part: the first layer order leaves out filament ${part.extruder}, used by "${part.name}"`
        );
      }
    }
  }
  const unlisted: number[] = [];
  for (let filament = 1; filament <= Math.max(...order); filament++) {
    if (!listed.has(filament)) unlisted.push(filament);
  }
  return [...unlisted, ...order];
}

function resolvePieces(pieces: readonly ThreeMFPiece[]): readonly ResolvedPiece[] {
  if (pieces.length === 0) {
    throw new Error('3MF multi-part: no pieces to export');
  }
  let nextId = 1;
  return pieces.map((piece) => {
    if (piece.parts.length === 0) {
      throw new Error(`3MF multi-part: piece "${piece.name}" has no parts`);
    }
    // A component may only reference an object defined before it, so the part
    // meshes take the lower ids and the piece that groups them takes the next.
    const parts = piece.parts.map((part): ResolvedPart => {
      if (!Number.isInteger(part.extruder) || part.extruder < 1 || part.extruder > MAX_EXTRUDER) {
        throw new Error(
          `3MF multi-part: part "${part.name}" has extruder ${part.extruder}, outside 1 to ${MAX_EXTRUDER}`
        );
      }
      validateMeshData(part.vertices, part.normals);
      return {
        objectId: nextId++,
        name: part.name,
        extruder: part.extruder,
        mesh: deduplicateVertices(part.vertices),
      };
    });
    return {
      objectId: nextId++,
      name: piece.name,
      parts,
      placement: piece.placement,
      bbox: mergeBBoxes(parts.map((part) => computeBBox(part.mesh.vertices))),
    };
  });
}

function buildMultiPartModelXML(
  pieces: readonly ResolvedPiece[],
  options: ThreeMFMultiPartOptions
): string {
  let xml = openModelElement();
  xml += buildMetadataXml(options);
  xml += '  <resources>\n';
  for (const piece of pieces) {
    for (const part of piece.parts) {
      const paint = options.paintParts
        ? new Array<number>(part.mesh.triangles.length).fill(part.extruder - 1)
        : undefined;
      xml += buildObjectXml(part.objectId, part.name, part.mesh, paint);
    }
    xml += `    <object id="${piece.objectId}" type="model" name="${escapeXml(piece.name)}">\n`;
    xml += '      <components>\n';
    for (const part of piece.parts) {
      xml += `        <component objectid="${part.objectId}" />\n`;
    }
    xml += '      </components>\n    </object>\n';
  }
  xml += '  </resources>\n';
  xml += '  <build>\n';

  // With no plate layout the pieces share one offset and keep the positions
  // they were built in. A placed export positions each piece on its own.
  const placed = pieces.some((piece) => piece.placement !== undefined);
  const shared = centeringTranslation(
    mergeBBoxes(pieces.map((piece) => piece.bbox)),
    options.bedCenter
  );
  for (const piece of pieces) {
    const t = placed ? placedTranslation(piece) : shared;
    xml += `    <item objectid="${piece.objectId}" transform="1 0 0 0 1 0 0 0 1 ${formatFloat(t.x)} ${formatFloat(t.y)} ${formatFloat(t.z)}" />\n`;
  }
  xml += '  </build>\n';
  xml += '</model>';
  return xml;
}

function placedTranslation(piece: ResolvedPiece): { x: number; y: number; z: number } {
  const { bbox, placement } = piece;
  if (!bbox || !placement) return centeringTranslation(bbox);
  return {
    x: placement.x - (bbox.min.x + bbox.max.x) / 2,
    y: placement.y - (bbox.min.y + bbox.max.y) / 2,
    z: -bbox.min.z,
  };
}

/**
 * `Metadata/model_settings.config` for multi-part pieces. A `<part>` is matched
 * to its mesh by the id of the object the component references, and its
 * `extruder` is what puts that body on its filament. BambuStudio and OrcaSlicer
 * read it from a plain file, with no project config beside it.
 */
function buildMultiPartModelSettings(
  pieces: readonly ResolvedPiece[],
  firstLayerOrder: readonly number[] | undefined
): string {
  const objects = pieces.map((piece) => {
    const parts = piece.parts
      .map(
        (part) =>
          `    <part id="${part.objectId}" subtype="normal_part">\n` +
          `      <metadata key="name" value="${escapeXml(part.name)}"/>\n` +
          `      <metadata key="matrix" value="${IDENTITY_MATRIX}"/>\n` +
          `      <metadata key="extruder" value="${part.extruder}"/>\n` +
          `    </part>\n`
      )
      .join('');
    return (
      `  <object id="${piece.objectId}">\n` +
      `    <metadata key="name" value="${escapeXml(piece.name)}"/>\n` +
      `    <metadata key="extruder" value="${piece.parts[0].extruder}"/>\n` +
      parts +
      `  </object>\n`
    );
  });
  const order = firstLayerOrder ? completeFirstLayerOrder(pieces, firstLayerOrder) : undefined;
  // A plate entry is the only place a plain file can carry a plate setting, so
  // an unplaced export that sets one lists its pieces on the first plate. The
  // slicer still centres them on the bed as one group.
  const unplacedPlate = order && pieces.every((piece) => !piece.placement) ? 0 : undefined;
  const plates = buildPlateEntries(
    pieces.flatMap((piece) => {
      const plate = piece.placement?.plate ?? unplacedPlate;
      return plate === undefined ? [] : [{ objectId: piece.objectId, plate }];
    }),
    order
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${objects.join('')}${plates.join('')}</config>\n`;
}
