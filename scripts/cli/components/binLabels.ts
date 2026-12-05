import type { BinParams } from '@/shared/types/bin';
import { collectTextFontFamilies } from '@/shared/utils/textFonts';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import type { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { prepareKernel } from '../core/kernel';

export async function binLabelWarnings(
  params: BinParams,
  dim: ReturnType<typeof deriveDimensions>
) {
  if (!params.label.enabled || params.label.mode === 'socket') return [];
  const layout = dim.isSlotted
    ? null
    : planLabelTabLayout(params, dim.innerW, dim.innerD, dim.interiorHeight, params.wallThickness);
  const captions =
    (layout?.spansRows ?? params.label.span)
      ? params.label.rowTexts
      : params.compartments.compartmentTexts;
  if (!captions?.some((caption) => caption.trim())) return [];

  await prepareKernel([...collectTextFontFamilies(params)]);
  const { planLabelTextOverflow } =
    await import('@/features/generation/worker/generators/labelTextFit');
  const overflow = new Set(planLabelTextOverflow(params).map(({ index }) => index));
  const hosted = new Set(
    layout?.plannedRows.flatMap(({ slots }) => slots.map(({ cellId }) => cellId))
  );
  const path =
    (layout?.spansRows ?? params.label.span)
      ? '/params/label/rowTexts'
      : '/params/compartments/compartmentTexts';
  return captions.flatMap((caption, index) => {
    if (!caption.trim()) return [];
    const reason = !hosted.has(index)
      ? 'the shelf settings and compartment layout leave no label shelf at the selected edge'
      : overflow.has(index)
        ? `the text does not fit the available width and depth of its ${params.label.depth} mm shelf. Increase shelf depth or width, lower the minimum font size, or shorten the caption`
        : undefined;
    return reason
      ? [{ path: `${path}/${index}`, message: `Label "${caption}" was omitted because ${reason}.` }]
      : [];
  });
}
