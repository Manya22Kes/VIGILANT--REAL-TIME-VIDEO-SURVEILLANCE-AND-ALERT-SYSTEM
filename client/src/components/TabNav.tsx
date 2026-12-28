import { NavLink } from "react-router-dom";
import { Home, Video, Bell, BarChart3 } from "lucide-react";

const tabs = [
  { to: "/", label: "home", icon: Home, end: true },
  { to: "/live", label: "live feed", icon: Video },
  { to: "/alerts", label: "alerts history", short: "alerts", icon: Bell },
  { to: "/stats", label: "model stats", short: "stats", icon: BarChart3 },
];

export default function TabNav() {
  return (
    <nav className="grid grid-cols-4 sm:flex gap-1 px-2 py-1.5 sm:px-6 sm:py-3.5 bg-[#050608] border-b border-[#132227]">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) =>
            `flex flex-col sm:flex-row items-center gap-1 sm:gap-2 px-1 py-2 sm:px-4 rounded text-[11px] sm:text-sm font-mono tracking-wide transition-colors ${
              isActive ? "bg-[#0f2226] text-[#4de8f5]" : "text-[#6b7d82] hover:text-[#a9bcc2]"
            }`
          }
        >
          <tab.icon size={16} />
          <span className="sm:hidden">{tab.short ?? tab.label}</span>
          <span className="hidden sm:inline">{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
