import { Plate } from "@/ui/plate";

type RecipePictureProps = {
  imageId: string | null;
  className: string;
  /** For lists, where the full picture would only take longer to load. */
  isSmall?: boolean;
};

/** The picture of a recipe, or an empty plate. The title stands beside it, so it says nothing new. */
export function RecipePicture({ imageId, className, isSmall }: RecipePictureProps) {
  if (!imageId) {
    return (
      <span className={`grid place-items-center bg-enamel-soft ${className}`}>
        <Plate className="size-10 rounded-full bg-plate text-rim" />
      </span>
    );
  }
  return <img src={`/bilder/${imageId}${isSmall ? "/klein" : ""}`} alt="" loading="lazy" className={`object-cover ${className}`} />;
}
