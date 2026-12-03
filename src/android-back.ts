const exitWindowMs = 2000;

export function createAndroidBackHandler({ isOverview, showOverview, promptExit, exitApp }: {
  isOverview(): boolean;
  showOverview(): void;
  promptExit(): void;
  exitApp(): void;
}) {
  let lastBack: number | null = null;
  return {
    onBack(now = performance.now()) {
      const overview = isOverview();
      if (overview && lastBack !== null && now - lastBack <= exitWindowMs) {
        lastBack = null;
        exitApp();
        return true;
      }
      lastBack = now;
      if (!overview) showOverview();
      promptExit();
      return true;
    },
    reset() { lastBack = null; },
  };
}
