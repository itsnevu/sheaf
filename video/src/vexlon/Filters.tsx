import { C } from "./theme";

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4));

/** Flat duotone: any ink in the source becomes the variant colour, alpha kept. */
const flat = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1 0`;
};

/** Mounted once; engravings reference these by id. */
export const Filters: React.FC = () => (
  <svg width={0} height={0} style={{ position: "absolute" }}>
    <defs>
      <filter id="vexlon-paper" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values={flat(C.paper)} />
      </filter>
      <filter id="vexlon-shadow" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values={flat(C.shadow)} />
      </filter>
    </defs>
  </svg>
);
