import { useMediaQuery } from "../lib/useMediaQuery";

// Decorative circuit animation, densest along its right edge. Position it with className;
// `mirrored` flips it so the dense edge is on the left.
export default function CircuitBackdrop({ className, mirrored = false }: { className: string; mirrored?: boolean }) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  return (
    <div aria-hidden="true" className={`absolute pointer-events-none overflow-hidden circuit-in ${className}`}>
      <video
        key={String(reducedMotion)}
        src={reducedMotion ? undefined : "/circuit.mp4"}
        poster="/circuit.jpg"
        autoPlay={!reducedMotion}
        muted
        loop
        playsInline
        disablePictureInPicture
        tabIndex={-1}
        className={`block w-full h-full object-cover object-right-top ${mirrored ? "-scale-x-100" : ""}`}
      />
    </div>
  );
}
