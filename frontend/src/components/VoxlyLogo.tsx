import React from "react";

export interface VoxlyLogoProps {
  /**
   * - "dark-bg": Letras blancas (#FFFFFF) + burbuja degradada azul/aqua (ideal para fondo #0B0F19)
   * - "light-bg": Letras oscuras (#0B0F19) + burbuja degradada azul/aqua (ideal para fondo claro #F8FAFC)
   * - "isotipo": Solo la burbuja de voz/chat degradada con las 3 barras de onda
   */
  readonly variant?: "dark-bg" | "light-bg" | "isotipo";
  readonly className?: string;
}

/**
 * Logotipo Oficial Vectorial de Voxly (Basado en los activos oficiales adjuntos).
 * Renderizado en SVG puro con dimensiones explícitas para garantizar CLS = 0
 * y nitidez absoluta en pantallas Retina/Mobile-First.
 */
export function VoxlyLogo({
  variant = "dark-bg",
  className = "h-10 w-auto"
}: VoxlyLogoProps) {
  if (variant === "isotipo") {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 1024 1024"
        className={className}
        role="img"
        aria-label="Voxly Isotipo"
      >
        <defs>
          <linearGradient id="voxly_iso_grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2D7BFF" />
            <stop offset="0.52" stopColor="#2EE6D6" />
            <stop offset="1" stopColor="#2CEAA3" />
          </linearGradient>
        </defs>
        <path
          d="M 512.00 81.92 C 749.53 81.92, 942.08 274.47, 942.08 512.00 C 942.08 749.53, 749.53 942.08, 512.00 942.08 L 202.34 942.08 C 135.83 942.08, 81.92 888.17, 81.92 821.66 L 81.92 512.00 C 81.92 274.47, 274.47 81.92, 512.00 81.92 Z"
          fill="url(#voxly_iso_grad)"
        />
        <rect
          x="343.19"
          y="395.88"
          width="75.26"
          height="232.24"
          rx="37.63"
          fill="#FFFFFF"
        />
        <rect
          x="474.37"
          y="284.06"
          width="75.26"
          height="455.88"
          rx="37.63"
          fill="#FFFFFF"
        />
        <rect
          x="605.54"
          y="365.77"
          width="75.26"
          height="292.45"
          rx="37.63"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  const textFill = variant === "light-bg" ? "#0B0F19" : "#FFFFFF";
  const gradId =
    variant === "light-bg" ? "voxly_wm_light_grad" : "voxly_wm_dark_grad";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="580 170 1240 480"
      className={className}
      role="img"
      aria-label="Voxly"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2D7BFF" />
          <stop offset="0.52" stopColor="#2EE6D6" />
          <stop offset="1" stopColor="#2CEAA3" />
        </linearGradient>
      </defs>
      <path
        d="M300 129 440 554H589L384 0H214L10 554H160Z"
        fill={textFill}
        transform="translate(635.52,504.00) scale(0.42000,-0.42000)"
      />
      <path
        d="M 1032.00 271.14 C 1096.35 271.14, 1148.52 323.31, 1148.52 387.66 C 1148.52 452.01, 1096.35 504.18, 1032.00 504.18 L 948.11 504.18 C 930.09 504.18, 915.48 489.57, 915.48 471.55 L 915.48 387.66 C 915.48 323.31, 967.65 271.14, 1032.00 271.14 Z"
        fill={`url(#${gradId})`}
      />
      <rect
        x="986.27"
        y="356.20"
        width="20.39"
        height="62.92"
        rx="10.20"
        fill="#FFFFFF"
      />
      <rect
        x="1021.80"
        y="325.91"
        width="20.39"
        height="123.51"
        rx="10.20"
        fill="#FFFFFF"
      />
      <rect
        x="1057.34"
        y="348.04"
        width="20.39"
        height="79.23"
        rx="10.20"
        fill="#FFFFFF"
      />
      <path
        d="M375 0 261 172 160 0H10L191 278L8 554H166L279 383L381 554H531L349 278L533 0Z"
        fill={textFill}
        transform="translate(1176.90,504.00) scale(0.42000,-0.42000)"
      />
      <path
        d="M209 740V0H69V740Z"
        fill={textFill}
        transform="translate(1398.66,504.00) scale(0.42000,-0.42000)"
      />
      <path
        d="M599 554 256 -262H107L227 14L5 554H162L305 167L450 554Z"
        fill={textFill}
        transform="translate(1510.38,504.00) scale(0.42000,-0.42000)"
      />
    </svg>
  );
}
