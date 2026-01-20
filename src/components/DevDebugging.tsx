import React, { useEffect, useState } from "react";
import { useGameContext } from "../hooks/gameContext";
import { useUserContext } from "../hooks/userContext";

// turn this off when building for production btw
const DEBUG = true;

const formatTime = (ms: number | null) => {
  if (!ms) return "never";
  try {
    return new Date(ms).toLocaleTimeString();
  } catch {
    return "unknown";
  }
};

const DevDebugging: React.FC = () => {
  const [enabled, setEnabled] = useState<boolean>(DEBUG);
  const [lastAction, setLastAction] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);

  const {
    checkingUpdates,
    checkForUpdates,
    availableVersions,
    selectedVersion,
    updateAvailable,
    updateDismissed,
    dismissUpdateForNow,
    restoreUpdatePrompt,
    gameDir,
  } = useGameContext();

  const { username } = useUserContext();

  useEffect(() => {
    if (!checkingUpdates && lastAction === "checking") {
      setLastAction("checked");
      setLastCheckedAt(Date.now());
    }
  }, [checkingUpdates, lastAction]);

  const runCheck = async () => {
    setLastError(null);
    setLastAction("checking");
    try {
      await checkForUpdates("manual");
      setLastAction("checked");
      setLastCheckedAt(Date.now());
    } catch (err: any) {
      setLastAction("error");
      setLastError(err?.message ?? String(err));
    }
  };

  if (!enabled) return null;

  return (
    <div
      style={{
        position: "fixed",
        left: 16,
        top: 72,
        zIndex: 9999,
        background: "rgba(16,18,24,0.85)",
        color: "#fff",
        padding: 12,
        borderRadius: 8,
        minWidth: 340,
        boxShadow: "0 8px 24px rgba(0,0,0,0.6)",
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 13,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ fontWeight: 800, fontSize: 14 }}>Dev Debugging</div>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            onClick={() => setEnabled((v) => !v)}
            style={{ padding: "4px 8px", borderRadius: 6, background: "#222", color: "#fff", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            {enabled ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      <div style={{ marginTop: 8, lineHeight: 1.25 }}>
        <div style={{ fontWeight: 700 }}>Status:</div>
        <div style={{ marginTop: 6 }}>
          {checkingUpdates ? (
            <div style={{ color: "#93c5fd", fontWeight: 700 }}>Checking versions…</div>
          ) : lastAction === "error" || lastError ? (
            <div>
              <div style={{ color: "#fca5a5", fontWeight: 700 }}>Version check failed</div>
              <div style={{ marginTop: 6, color: "#ffdcdc", wordBreak: "break-word" }}>{lastError}</div>
            </div>
          ) : (
            <div style={{ color: "#bbf7d0" }}>Idle — last checked: {formatTime(lastCheckedAt)}</div>
          )}
        </div>

        <div style={{ marginTop: 10, fontWeight: 700 }}>Summary:</div>
        <div style={{ marginTop: 6 }}>
          <div>GameDir: {gameDir ?? "(not set)"}</div>
          <div>Username: {username ?? "(not signed)"}</div>
          <div>Available versions: {availableVersions.length}</div>
          <div>Selected index: {selectedVersion}</div>
          <div>Update available: {updateAvailable ? "yes" : "no"}</div>
          <div>Update dismissed: {updateDismissed ? "yes" : "no"}</div>
        </div>

        <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            onClick={() => { void runCheck(); }}
            style={{ padding: "6px 10px", borderRadius: 8, background: "linear-gradient(90deg,#2563eb,#60a5fa)", color: "#fff", fontWeight: 700 }}
          >
            Check Now
          </button>
          <button
            onClick={() => { dismissUpdateForNow(); setLastAction(null); }}
            style={{ padding: "6px 10px", borderRadius: 8, background: "#333", color: "#fff" }}
          >
            Dismiss Update
          </button>
          <button
            onClick={() => { restoreUpdatePrompt(); setLastAction(null); }}
            style={{ padding: "6px 10px", borderRadius: 8, background: "#333", color: "#fff" }}
          >
            Restore Prompt
          </button>
          <button
            onClick={() => { setLastError(null); setLastAction(null); }}
            style={{ padding: "6px 10px", borderRadius: 8, background: "#222", color: "#fff" }}
          >
            Clear
          </button>
        </div>
      </div>
    </div>
  );
};

export default DevDebugging;
