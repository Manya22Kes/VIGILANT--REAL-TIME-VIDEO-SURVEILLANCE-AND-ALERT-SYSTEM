import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { api, type SystemStatus } from "../lib/api";
import { useCameraStatus } from "../lib/cameraStatus";
import { useAuth } from "../lib/authContext";
import { useSoundStatus } from "../lib/soundStatus";
import BracketMark from "./BracketMark";

function Dot({ color }: { color: string }) {
  return <span className="inline-block w-1.5 h-1.5 rounded-full mr-2" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />;
}

// Full wording where it fits, a shorter version below that.
function Status({ color, label, short }: { color: string; label: string; short: string }) {
  return (
    <span className="flex items-center whitespace-nowrap">
      <Dot color={color} />
      <span className="hidden xl:inline">{label}</span>
      <span className="xl:hidden">{short}</span>
    </span>
  );
}

export default function StatusBar() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const { state: cameraState } = useCameraStatus();
  const { logout } = useAuth();
  const { muted, toggleMuted } = useSoundStatus();

  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      api
        .systemStatus()
        .then((s) => {
          if (!cancelled) {
            setStatus(s);
            setFailed(false);
          }
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    };
    poll();
    const id = setInterval(poll, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const backendColor = failed ? "#ff6b5e" : "#4de8f5";
  const backendLabel = failed ? "backend offline" : "backend connected";

  const modelColor = !status?.inference.reachable ? "#ff6b5e" : status.inference.model_source === "custom" ? "#4de8f5" : "#f2b94d";
  const modelLabel = !status?.inference
    ? "checking model…"
    : !status.inference.reachable
      ? "model unreachable"
      : status.inference.model_source === "custom"
        ? "trained model loaded"
        : status.inference.model_source === "not_loaded_yet"
          ? "model idle"
          : "fallback model";

  const modelShort = !status?.inference
    ? "model…"
    : !status.inference.reachable
      ? "no model"
      : status.inference.model_source === "custom"
        ? "model ok"
        : status.inference.model_source === "not_loaded_yet"
          ? "model idle"
          : "fallback";

  const weaponState = status?.inference.weapon_model;
  const weaponReady = weaponState === "loaded" || weaponState === "available" || weaponState === "not_loaded_yet";
  const weaponColor = !status?.inference.reachable ? "#5c6e74" : weaponReady ? "#4de8f5" : "#f2b94d";
  const weaponLabel = !status?.inference.reachable ? "weapon model n/a" : weaponReady ? "weapon detection on" : "weapon detection off";

  const weaponShort = !status?.inference.reachable ? "weapon n/a" : weaponReady ? "weapon on" : "weapon off";

  const camColor = cameraState === "active" ? "#4de8f5" : cameraState === "error" ? "#ff6b5e" : "#5c6e74";
  const camLabel = cameraState === "active" ? "camera active" : cameraState === "error" ? "camera error" : "camera inactive";

  return (
    <div className="flex flex-wrap items-center gap-x-2 md:gap-x-4 lg:gap-x-7 gap-y-2.5 px-4 py-2.5 sm:px-6 sm:py-3.5 bg-[#070b0d] border-b border-[#132227] font-mono text-sm tracking-wide text-[#7c9098]">
      <span className="flex items-center gap-2 text-[#f5f8f9] font-bold tracking-widest text-base sm:text-xl">
        <BracketMark size={19} />
        VIGILANT.
      </span>
      <div className="order-last md:order-none w-full md:w-auto flex flex-wrap justify-between md:justify-start gap-x-2 md:gap-x-4 xl:gap-x-7 gap-y-1 text-[11px] md:text-xs xl:text-sm">
        <Status color={backendColor} label={backendLabel} short={failed ? "offline" : "online"} />
        <Status color={modelColor} label={modelLabel} short={modelShort} />
        <Status color={weaponColor} label={weaponLabel} short={weaponShort} />
        <Status color={camColor} label={camLabel} short={camLabel.replace("camera", "cam").replace("inactive", "off").replace("active", "on")} />
      </div>
      <button
        onClick={toggleMuted}
        title={muted ? "unmute detection ping" : "mute detection ping"}
        aria-label={muted ? "sound off" : "sound on"}
        className="ml-auto flex items-center justify-center gap-2 px-3 py-1.5 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-sm tracking-wide border border-[#2a3a40] text-[#93a2a8] hover:bg-[#0f1a1d] rounded"
      >
        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        <span className="hidden lg:inline">{muted ? "sound off" : "sound on"}</span>
      </button>
      <button
        onClick={logout}
        className="px-3 py-1.5 pointer-coarse:min-h-11 whitespace-nowrap text-sm tracking-wide border border-[#2a3a40] text-[#93a2a8] hover:bg-[#0f1a1d] rounded"
      >
        log out
      </button>
    </div>
  );
}
