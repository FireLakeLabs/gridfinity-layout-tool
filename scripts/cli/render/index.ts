import { encodePng } from './png';
import { renderRgb } from './raster';
import type { RenderMesh, RenderOptions } from './raster';

export { BOOK_RENDER_VIEWS, poseBookMesh } from './book';
export type { BookRenderPose } from './book';
export { renderContactSheet } from './contactSheet';
export type { ContactSheetOptions, ContactSheetTile } from './contactSheet';
export { encodePng } from './png';
export type { RgbImage } from './png';
export { renderRgb } from './raster';
export type { RenderGroup, RenderMesh, RenderOptions } from './raster';
export { NAMED_VIEWS, turntableViews } from './views';
export type { NamedView, RenderView } from './views';

export function renderPng(mesh: RenderMesh, options?: RenderOptions): Buffer {
  return encodePng(renderRgb(mesh, options));
}
