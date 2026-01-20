import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { getGameVersions } from "../utils/game";

interface GameContextType {
  gameDir: string | null;
  versionType: VersionType;
  setVersionType: (t: VersionType) => void;
  availableVersions: GameVersion[];
  selectedVersion: number;
  setSelectedVersion: (idx: number) => void;
  updateAvailable: boolean;
  updateDismissed: boolean;
  dismissUpdateForNow: () => void;
  restoreUpdatePrompt: () => void;
  installing: boolean;
  installProgress: InstallProgress;
  patchingOnline: boolean;
  patchProgress: InstallProgress;
  pendingOnlinePatch: boolean;
  checkingUpdates: boolean;
  versionsUnavailable: boolean;
  versionsError: string | null;
  launching: boolean;
  gameLaunched: boolean;
  installGame: (version: GameVersion) => void;
  launchGame: (version: GameVersion, username: string) => void;
  checkForUpdates: (reason?: "startup" | "manual") => Promise<void>;
  startPendingOnlinePatch: () => void;
}

export const GameContext = createContext<GameContextType | null>(null);

export const GameContextProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [gameDir, setGameDir] = useState<string | null>(null);

  const [versionType, setVersionType] = useState<VersionType>("release");
  const [releaseVersions, setReleaseVersions] = useState<GameVersion[]>([]);
  const [preReleaseVersions, setPreReleaseVersions] = useState<GameVersion[]>([]);
  const releaseVersionsRef = useRef<GameVersion[]>([]);
  const preReleaseVersionsRef = useRef<GameVersion[]>([]);
  const [selectedIndexByType, setSelectedIndexByType] = useState<
    Record<VersionType, number>
  >({ "release": 0, "pre-release": 0 });

  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState<InstallProgress>({
    phase: "download",
    percent: 0,
    total: 0,
    current: 0,
  });
  const [patchingOnline, setPatchingOnline] = useState(false);
  const [patchProgress, setPatchProgress] = useState<InstallProgress>({
    phase: "online-patch",
    percent: -1,
  });
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [versionsUnavailable, setVersionsUnavailable] = useState(false);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const [gameLaunched, setGameLaunched] = useState(false);
  const retriesRef = useRef(0);

  useEffect(() => {
    releaseVersionsRef.current = releaseVersions;
  }, [releaseVersions]);

  useEffect(() => {
    preReleaseVersionsRef.current = preReleaseVersions;
  }, [preReleaseVersions]);

  const availableVersions = versionType === "release" ? releaseVersions : preReleaseVersions;
  const selectedVersion = selectedIndexByType[versionType] ?? 0;

  const setSelectedVersion = useCallback(
    (idx: number) => {
      setSelectedIndexByType((prev) => ({ ...prev, [versionType]: idx }));
    },
    [versionType]
  );

  const dismissUpdateForNow = useCallback(() => {
    setUpdateDismissed(true);

    // When dismissing update, snap back to the newest *installed* release (so Play is available).
    if (versionType !== "release") setVersionType("release");

    const installed = releaseVersions
      .filter((v) => v.installed)
      .sort((a, b) => b.build_index - a.build_index);
    const newestInstalled = installed.length ? installed[0] : null;
    if (!newestInstalled) return;
    const idx = releaseVersions.findIndex(
      (v) => v.build_index === newestInstalled.build_index && v.type === "release",
    );
    if (idx !== -1) {
      setSelectedIndexByType((prev) => ({ ...prev, release: idx }));
    }
  }, [releaseVersions, versionType]);

  const restoreUpdatePrompt = useCallback(() => {
    setUpdateDismissed(false);
  }, []);

  const installGame = useCallback(
    (version: GameVersion) => {
      if (!gameDir) return;

      window.ipcRenderer.send("install-game", gameDir, version);
    },
    [gameDir]
  );

  const launchGame = useCallback(
    (version: GameVersion, username: string) => {
      if (!gameDir || !version.installed) return;
      setLaunching(true);

      // Persist last executed version so it becomes the default selection next launch.
      try {
        localStorage.setItem(
          `selectedVersion:${version.type}`,
          version.build_index.toString(),
        );
      } catch {
        // ignore
      }

      // Register listeners before sending the IPC message to avoid races.
      window.ipcRenderer.once("launched", () => {
        setLaunching(false);
        setGameLaunched(true);
      });
      window.ipcRenderer.once("launch-finished", () => {
        setLaunching(false);
        setGameLaunched(false);
      });
      window.ipcRenderer.once("launch-error", (_, error?: string) => {
        setLaunching(false);
        setGameLaunched(false);
        if (error) {
          console.error("Launch error:", error);
          alert(`Launch failed: ${error}`);
        } else {
          alert("Launch failed: Unknown error");
        }
      });

      const customUUID = (localStorage.getItem("customUUID") || "").trim();
      const uuidArg = customUUID.length ? customUUID : null;

      window.ipcRenderer.send("launch-game", gameDir, version, username, uuidArg);
    },
    [gameDir]
  );

  const checkForUpdates = useCallback(
    async (reason: "startup" | "manual" = "startup") => {
      if (!gameDir) return;
      setCheckingUpdates(true);
      setVersionsUnavailable(false);
      setVersionsError(null);

      try {
        const installed = (await window.ipcRenderer.invoke(
          "list-installed-versions",
          gameDir,
        )) as Array<{ type: VersionType; build_index: number; isLatest?: boolean }>;

        const releaseInstalledSet = new Set<number>();
        const preReleaseInstalledSet = new Set<number>();
        for (const item of installed) {
          if (item.type === "release") {
            releaseInstalledSet.add(item.build_index);
          } else {
            preReleaseInstalledSet.add(item.build_index);
          }
        }

        const isInstalled = (t: VersionType, idx: number) =>
          t === "release" ? releaseInstalledSet.has(idx) : preReleaseInstalledSet.has(idx);

        // so it doesnt hang forever
        const timeoutMs = 12000;
        const withTimeout = async <T,>(p: Promise<T>, ms: number) =>
          Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

        let remoteRelease: GameVersion[] = [];
        let remotePre: GameVersion[] = [];
        let fetchError: string | null = null;
        try {
          const [r, p] = await Promise.all([
            withTimeout(getGameVersions("release"), timeoutMs),
            withTimeout(getGameVersions("pre-release"), timeoutMs),
          ]);
          remoteRelease = r as GameVersion[];
          remotePre = p as GameVersion[];
        } catch (err: any) {
          fetchError = err?.message ? String(err.message) : String(err);
        }

        // when remote fetch fails
        let releaseBase = remoteRelease.length ? remoteRelease : releaseVersionsRef.current;
        let preBase = remotePre.length ? remotePre : preReleaseVersionsRef.current;

        // if there is installed stuff but no remote data
        if ((!releaseBase || !releaseBase.length) && releaseInstalledSet.size) {
          releaseBase = Array.from(releaseInstalledSet).map((idx) => ({
            type: "release" as VersionType,
            build_index: idx,
            build_name: `Build-${idx}`,
            installed: true,
          } as GameVersion));
        }
        if ((!preBase || !preBase.length) && preReleaseInstalledSet.size) {
          preBase = Array.from(preReleaseInstalledSet).map((idx) => ({
            type: "pre-release" as VersionType,
            build_index: idx,
            build_name: `Build-${idx}`,
            installed: true,
          } as GameVersion));
        }

        const nextRelease = releaseBase.map((v) => ({
          ...v,
          installed: isInstalled("release", v.build_index),
        }));
        const nextPre = preBase.map((v) => ({
          ...v,
          installed: isInstalled("pre-release", v.build_index),
        }));

        setReleaseVersions(nextRelease);
        setPreReleaseVersions(nextPre);

        const newestInstalledRelease = nextRelease
          .filter((v) => v.installed)
          .reduce<GameVersion | undefined>((best, v) => {
            if (!best) return v;
            return v.build_index > best.build_index ? v : best;
          }, undefined);

        const latestRelease = nextRelease.find((v) => v.isLatest) ?? nextRelease[0];
        const hasUpdate =
          !!newestInstalledRelease && !!latestRelease && latestRelease.build_index > newestInstalledRelease.build_index;
        setUpdateAvailable(hasUpdate);

        // Default selection behavior (priority):
        // 1) Last used (persisted) per channel
        // 2) Newest installed for that channel
        // 3) Latest (newest) available
        const pickIndex = (
          list: GameVersion[],
          t: VersionType,
          newestInstalled?: GameVersion,
        ) => {
          const raw = localStorage.getItem(`selectedVersion:${t}`);
          const savedBuild = raw ? Number(raw) : NaN;
          if (Number.isFinite(savedBuild)) {
            const idx = list.findIndex((v) => v.build_index === savedBuild);
            if (idx !== -1) return idx;
          }

          if (newestInstalled) {
            const idx = list.findIndex((v) => v.build_index === newestInstalled.build_index);
            if (idx !== -1) return idx;
          }

          return list.length ? 0 : 0;
        };

        const newestInstalledPre = nextPre
          .filter((v) => v.installed)
          .reduce<GameVersion | undefined>((best, v) => {
            if (!best) return v;
            return v.build_index > best.build_index ? v : best;
          }, undefined);

        const releaseIdx = pickIndex(nextRelease, "release", newestInstalledRelease);
        const preIdx = pickIndex(nextPre, "pre-release", newestInstalledPre);

        setSelectedIndexByType((prev) => ({ ...prev, release: releaseIdx, "pre-release": preIdx }));

        // If user never picked anything, prefer release tab when available.
        if (nextRelease.length) setVersionType((prev) => prev || "release");

        // when no versions are available
        if ((!nextRelease.length && !nextPre.length) || fetchError) {
          const msg = fetchError ?? "No versions found";
          setVersionsUnavailable(true);
          setVersionsError(msg);

          const MAX_RETRIES = 4;
          if (reason === "startup" && retriesRef.current < MAX_RETRIES) {
            const backoff = Math.min(30000, 1500 * 2 ** retriesRef.current);
            retriesRef.current += 1;
            setTimeout(() => {
              void checkForUpdates("startup");
            }, backoff);
          }
        } else {
          setVersionsUnavailable(false);
          setVersionsError(null);
          retriesRef.current = 0;
        }
      } finally {
        setCheckingUpdates(false);
      }
    },
    [gameDir]
  );

  useEffect(() => {
    if (!window.config) return;

    const bounceTimeout = 200;
    let lastUpdateProgress: number;
    const lastProgressRef = { current: null as InstallProgress | null };

    window.ipcRenderer.on("install-progress", (_, progress: InstallProgress) => {
      const now = Date.now();
      const last = lastProgressRef.current;

      // Never drop phase changes (this was causing the UI to get stuck on "Downloading...").
      const phaseChanged = !last || last.phase !== progress.phase;
      const allowThrough =
        phaseChanged ||
        progress.percent === -1 ||
        progress.percent === 100 ||
        !lastUpdateProgress ||
        now - lastUpdateProgress >= bounceTimeout;

      if (!allowThrough) return;

      lastUpdateProgress = now;
      lastProgressRef.current = progress;
      setInstallProgress(progress);
    });

    // Online client patch (startup) progress
    // Only show patching UI when a download actually starts (progress events).
    window.ipcRenderer.on(
      "online-patch-progress",
      (_, progress: InstallProgress) => {
        setPatchingOnline(true);
        setPatchProgress(progress);
      }
    );
    window.ipcRenderer.on("online-patch-finished", () => {
      setPatchingOnline(false);
    });
    window.ipcRenderer.on(
      "online-unpatch-progress",
      (_, progress: InstallProgress) => {
        setPatchingOnline(true);
        setPatchProgress(progress);
      }
    );
    window.ipcRenderer.on("online-unpatch-finished", () => {
      setPatchingOnline(false);
    });
    window.ipcRenderer.on("online-unpatch-error", (_, error: string) => {
      setPatchingOnline(false);
      console.error("Online unpatch error:", error);
      alert(`Disable patch failed: ${error}`);
    });
    window.ipcRenderer.on("online-patch-error", (_, error: string) => {
      setPatchingOnline(false);
      console.error("Online patch error:", error);
      alert(`Online patch failed: ${error}`);
    });
    window.ipcRenderer.on("install-started", () => {
      setInstalling(true);
    });
    window.ipcRenderer.on("install-finished", (_, version) => {
      setInstalling(false);

      // Immediately reflect install completion in UI (Play should appear right away).
      try {
        localStorage.setItem(
          `selectedVersion:${version.type}`,
          String(version.build_index),
        );
      } catch {
        // ignore
      }

      const applyInstalled = (list: GameVersion[]) => {
        const next = list.map((v) =>
          v.type === version.type && v.build_index === version.build_index
            ? { ...v, installed: true }
            : v,
        );

        // If the version isn't present (rare/offline), append a minimal entry.
        if (!next.some((v) => v.type === version.type && v.build_index === version.build_index)) {
          next.unshift({
            ...version,
            installed: true,
          });
        }

        // Keep newest-first ordering.
        next.sort((a, b) => b.build_index - a.build_index);
        return next;
      };

      if (version.type === "release") {
        setReleaseVersions((prev) => {
          const next = applyInstalled(prev);
          const idx = next.findIndex((v) => v.build_index === version.build_index);
          if (idx !== -1) {
            setSelectedIndexByType((p) => ({ ...p, release: idx }));
          }
          return next;
        });
      } else {
        setPreReleaseVersions((prev) => {
          const next = applyInstalled(prev);
          const idx = next.findIndex((v) => v.build_index === version.build_index);
          if (idx !== -1) {
            setSelectedIndexByType((p) => ({ ...p, "pre-release": idx }));
          }
          return next;
        });
      }

      // Then refresh installed state from filesystem (and remote if available).
      void checkForUpdates("manual");
    });
    window.ipcRenderer.on("install-error", (_, error) => {
      setInstalling(false);
      alert(`Installation failed: ${error}`);
    });

    (async () => {
      const defaultGameDirectory =
        await window.config.getDefaultGameDirectory();

      setGameDir(defaultGameDirectory);
    })();
  }, []);

  useEffect(() => {
    if (!gameDir) return;
    // Fetch list early (during launcher startup), but do not start patching until UI is visible.
    checkForUpdates("startup");
  }, [gameDir, checkForUpdates]);

  useEffect(() => {
    if (!availableVersions.length) return;
    const selected = availableVersions[selectedVersion];
    if (!selected) return;
    localStorage.setItem(`selectedVersion:${versionType}`, selected.build_index.toString());
  }, [selectedVersion, availableVersions]);

  return (
    <GameContext.Provider
      value={{
        gameDir,
        versionType,
        setVersionType,
        availableVersions,
        selectedVersion,
        setSelectedVersion,
        updateAvailable,
        updateDismissed,
        dismissUpdateForNow,
        restoreUpdatePrompt,
        installing,
        installProgress,
        patchingOnline,
        patchProgress,
        pendingOnlinePatch: false,
        checkingUpdates,
        versionsUnavailable,
        versionsError,
        launching,
        gameLaunched,
        installGame,
        launchGame,
        checkForUpdates,
        startPendingOnlinePatch: () => {},
      }}
    >
      {children}
    </GameContext.Provider>
  );
};

export const useGameContext = () => {
  const context = useContext(GameContext);
  if (!context)
    throw new Error("useGameContext must be used within a GameContextProvider");
  return context;
};
