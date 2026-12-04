/**
 * Layout, Bins and Baseplate share the drawer editor switcher. The Bookshelf
 * Labs tab keeps its icon at laptop widths so the design name has room.
 * Destinations outside these editors share the switcher with no active tab.
 */
import { Button } from '@/design-system';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useBaseplateRouting } from '@/shared/hooks/useBaseplateRouting';
import { useCommunityRouting } from '@/shared/hooks/useCommunityRouting';
import { navigateToBookshelf, useBookshelfRouting } from '@/shared/hooks/useBookshelfRouting';
import { useLabelsRouting } from '@/shared/hooks/useLabelsRouting';
import { useIntentPrefetch } from '@/shared/hooks/useIntentPrefetch';
import type { IntentPrefetchHandlers } from '@/shared/hooks/useIntentPrefetch';
import { warmChunk } from '@/shared/utils/chunkWarmers';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';

interface ToolSwitcherProps {
  /** Compact mode for mobile layouts */
  compact?: boolean;
  /** Show icons only (no text labels) */
  iconOnly?: boolean;
  /**
   * Icons only below the xl breakpoint, labels from there up: below 1280px
   * the labels would take the room the design name needs.
   */
  labelsFromXl?: boolean;
}

type Tool = 'planner' | 'designer' | 'baseplate' | 'bookshelf';

interface ToolConfig {
  id: Tool;
  labelKey:
    | 'toolSwitcher.layout'
    | 'toolSwitcher.binDesigner'
    | 'toolSwitcher.baseplateGenerator'
    | 'bookBox.shelf.title';
  switchKey:
    | 'toolSwitcher.switchToPlanner'
    | 'toolSwitcher.switchToDesigner'
    | 'toolSwitcher.switchToBaseplate'
    | 'bookBox.shelf.title';
  iconPaths: readonly string[];
}

const TOOLS: ToolConfig[] = [
  {
    id: 'planner',
    labelKey: 'toolSwitcher.layout',
    switchKey: 'toolSwitcher.switchToPlanner',
    iconPaths: ICON_PATHS.dashboard,
  },
  {
    id: 'designer',
    labelKey: 'toolSwitcher.binDesigner',
    switchKey: 'toolSwitcher.switchToDesigner',
    iconPaths: ICON_PATHS.cube,
  },
  {
    id: 'baseplate',
    labelKey: 'toolSwitcher.baseplateGenerator',
    switchKey: 'toolSwitcher.switchToBaseplate',
    iconPaths: ICON_PATHS.baseplate,
  },
];

const BOOKSHELF: ToolConfig = {
  id: 'bookshelf',
  labelKey: 'bookBox.shelf.title',
  switchKey: 'bookBox.shelf.title',
  iconPaths: ['M3 5h4v14H3z M10 5h4v14h-4z M16 6l3-1 4 13-3 1z'],
};

function getSegmentPadding(iconOnly: boolean, compact: boolean): string {
  if (iconOnly && compact) return 'p-1.5';
  if (iconOnly) return 'px-2 py-1';
  if (compact) return 'px-2.5 py-2.5';
  return 'px-3 py-1';
}

function getIconSize(iconOnly: boolean, compact: boolean): string {
  if (iconOnly && compact) return 'w-5 h-5';
  if (compact) return 'w-3.5 h-3.5';
  return 'w-4 h-4';
}

export function ToolSwitcher({
  compact = false,
  iconOnly = false,
  labelsFromXl = false,
}: ToolSwitcherProps) {
  const t = useTranslation();
  const { isDesignerRoute, navigateToDesigner, navigateToPlanner } = useDesignerRouting();
  const { isBaseplateRoute, navigateToBaseplate } = useBaseplateRouting();
  const { isCommunityRoute } = useCommunityRouting();
  const { isLabelsRoute } = useLabelsRouting();
  const { available, isBookshelfRoute } = useBookshelfRouting();

  // Null on /community and /labels: you are not in an editor, and highlighting
  // the one you last used would claim otherwise. Every segment stays live, so
  // the switcher is also the way out of those routes.
  const activeTool: Tool | null = isBookshelfRoute
    ? 'bookshelf'
    : isCommunityRoute || isLabelsRoute
      ? null
      : isBaseplateRoute
        ? 'baseplate'
        : isDesignerRoute
          ? 'designer'
          : 'planner';

  const handleSwitch = (tool: Tool) => {
    if (tool === activeTool) return;
    if (tool === 'designer') {
      navigateToDesigner();
    } else if (tool === 'baseplate') {
      navigateToBaseplate();
    } else if (tool === 'bookshelf') {
      navigateToBookshelf();
    } else {
      navigateToPlanner();
    }
  };

  // The planner is the eager route and has nothing to fetch. The other two are
  // lazy chunks whose fetch otherwise starts on the click, leaving the panel
  // blank for as long as it takes; a hover is the earliest honest signal that
  // one of them is about to be needed.
  const designerIntent = useIntentPrefetch('tool:designer', () => warmChunk('designer'));
  const baseplateIntent = useIntentPrefetch('tool:baseplate', () => warmChunk('baseplate'));
  const intentFor = (tool: Tool): Partial<IntentPrefetchHandlers> =>
    tool === 'designer' ? designerIntent : tool === 'baseplate' ? baseplateIntent : {};

  const segmentPadding =
    labelsFromXl && !iconOnly ? 'px-2 py-1 xl:px-3' : getSegmentPadding(iconOnly, compact);
  const fontSize = compact ? 'text-xs' : 'text-sm';
  const iconSize = getIconSize(iconOnly, compact);

  const segmentClass = (tool: Tool) =>
    `${segmentPadding} ${fontSize} font-medium rounded-md transition-all flex items-center justify-center gap-1.5 leading-none ${
      activeTool === tool
        ? 'bg-surface-elevated text-content shadow-sm'
        : 'text-content-tertiary hover:text-content-secondary'
    }`;

  return (
    <div role="navigation" aria-label={t('toolSwitcher.toolSwitcher')} className="flex-shrink-0">
      <div
        className="flex whitespace-nowrap rounded-lg bg-surface p-0.5 border border-stroke-subtle"
        role="tablist"
        aria-label={t('toolSwitcher.activeTool')}
      >
        {(available ? [...TOOLS, BOOKSHELF] : TOOLS).map(
          ({ id, labelKey, switchKey, iconPaths }) => (
            <Button
              key={id}
              variant="ghost"
              role="tab"
              touchTarget={id === 'bookshelf'}
              aria-selected={activeTool === id}
              aria-label={t(labelKey)}
              onClick={() => handleSwitch(id)}
              {...intentFor(id)}
              title={activeTool !== id ? t(switchKey) : undefined}
              className={segmentClass(id)}
            >
              <svg className={iconSize} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                {iconPaths.map((d) => (
                  <path
                    key={d}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d={d}
                  />
                ))}
              </svg>
              {!iconOnly &&
                (labelsFromXl || id === 'bookshelf' ? (
                  <span className="hidden xl:inline">{t(labelKey)}</span>
                ) : (
                  t(labelKey)
                ))}
            </Button>
          )
        )}
      </div>
    </div>
  );
}
