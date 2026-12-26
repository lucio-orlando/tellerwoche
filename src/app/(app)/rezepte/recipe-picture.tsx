import { Plate } from "@/ui/plate";

/** The picture of a recipe, or an empty plate. The title stands beside it, so it says nothing new. */
export function RecipePicture({ imageId, className }: { imageId: string | null; className: string }) {
  if (!imageId) {
    return (
      <span className={`grid place-items-center bg-enamel-soft ${className}`}>
        <Plate className="size-10 rounded-full bg-plate text-rim" />
      </span>
    );
  }
  return <img src={`/bilder/${imageId}`} alt="" loading="lazy" className={`object-cover ${className}`} />;
}
