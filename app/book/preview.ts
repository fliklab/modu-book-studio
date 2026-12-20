// The jacket uses its own typesetting and reserves space for the five captions.
export function previewSize(
  paper: { width: number; height: number },
  pages: 1 | 2,
  spineWidth?: number,
) {
  if (spineWidth === undefined)
    return { width: paper.width * pages, height: paper.height };
  const cover = 320;
  return {
    width: cover * 2.9 + spineWidth,
    height: (cover * paper.height) / paper.width + 30,
  };
}

export function fitScale(
  viewport: { width: number; height: number },
  preview: { width: number; height: number },
) {
  return Math.min(
    1,
    viewport.width / preview.width,
    viewport.height / preview.height,
  );
}

// Multipliers relative to fit. Keep zoom independent of print and saved settings.
export const zoomSteps = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4];
export const fitIndex = zoomSteps.indexOf(1);
