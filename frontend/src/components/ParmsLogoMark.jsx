export default function ParmsLogoMark({ className = 'h-16 w-16' }) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Parms Group SmartTap Logo"
    >
      {/* Outer Gold-Bordered Hexagon */}
      <path
        d="M60 8L105 33.5V86.5L60 112L15 86.5V33.5L60 8Z"
        stroke="#D4A72C"
        strokeWidth="6"
        strokeLinejoin="round"
        fill="#0A231E"
      />
      {/* Inner Emerald Ring */}
      <path
        d="M60 17L97 38V82L60 103L23 82V38L60 17Z"
        stroke="#10B981"
        strokeOpacity="0.45"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* NFC Wave Arcs */}
      <path
        d="M36 67C36 47 48 35 65 35C81 35 92 46 92 62"
        stroke="#D4A72C"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path
        d="M44 69C44 54 53 45 65 45C75 45 83 52 83 63"
        stroke="#EAB308"
        strokeWidth="5"
        strokeLinecap="round"
      />
      {/* P Stem + Wave Loop */}
      <path
        d="M52 96V53H67C74 53 79 58 79 64.5C79 71 74 75.5 67 75.5H52"
        stroke="#F8FAFC"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Center NFC Dot */}
      <circle cx="66" cy="64.5" r="3.2" fill="#10B981" />
    </svg>
  );
}