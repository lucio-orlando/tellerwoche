type DishPlateProps = {
  imageId: string | null;
  title: string;
  /** In a list: the small version of the picture is sharp enough, and only loaded once somebody gets there. */
  isSmall?: boolean;
  /** Its size, such as `size-14`. Where it lies is up to what is around it. */
  className?: string;
};

/** The first letter or number, with its accent. Unlike `initialOf` of a person, it passes over pictures and quotation marks. */
const firstLetterOf = (title: string) => title.normalize("NFC").match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() ?? "";

/** A dish on a white plate, as a circle, or its first letter. Everybody reads the title beside it, so it says nothing itself. */
export function DishPlate({ imageId, title, isSmall, className = "" }: DishPlateProps) {
  return (
    <span className={`@container relative grid shrink-0 place-items-center rounded-full bg-plate shadow-[0_2px_5px_#2a1f3a26] forced-colors:border ${className}`}>
      {imageId ? (
        <img src={`/bilder/${imageId}${isSmall ? "/klein" : ""}`} alt="" loading={isSmall ? "lazy" : undefined} className="absolute inset-[12%] size-[76%] rounded-full object-cover" />
      ) : (
        <span aria-hidden="true" className="text-[42cqi] leading-none font-extrabold text-outline">
          {firstLetterOf(title)}
        </span>
      )}
    </span>
  );
}
