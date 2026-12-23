export default function ParmsLogoMark({ className = 'h-16 w-16' }) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Parms Group Company Logo"
    >
      {/* Outer Navy Hexagon */}
      <path
        d="M60 8L105 33.5V86.5L60 112L15 86.5V33.5L60 8Z"
        stroke="#0B2545"
        strokeWidth="8"
        strokeLinejoin="round"
        fill="#061224"
      />
      {/* Inner Gold Frame */}
      <path
        d="M60 17L97 38V82L60 103L23 82V38L60 17Z"
        stroke="#D4A72C"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {/* Royal Blue P / A Monogram */}
      <path
        d="M36 92V44L60 28L84 44V63L54 78L78 96"
        stroke="#0F4C9C"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Center Highlight Spire */}
      <path
        d="M60 34L44 76H54L60 58L66 76H76L60 34Z"
        fill="#E2EEFF"
      />
      {/* Gold Accent Leg */}
      <path
        d="M66 79L76 96"
        stroke="#D4A72C"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}