import { Fragment } from "react";
import { PRODUCT_SOURCE } from "@/domain/food-source";

const LINKS: Record<string, { url: string; text: string }> = {
  "{source}": { url: PRODUCT_SOURCE.url, text: PRODUCT_SOURCE.title },
  "{licence}": { url: PRODUCT_SOURCE.licenceUrl, text: PRODUCT_SOURCE.licence },
};

/** The credit for data about products, wherever it is shown. `text` is `productSource.text` of the messages. */
export function ProductCredit({ text }: { text: string }) {
  return (
    <p className="text-sm text-pretty text-muted">
      {text.split(/(\{source\}|\{licence\})/).map((part, index) => {
        const link = LINKS[part];
        return link ? (
          // In a new tab, as leaving would lose what is still open here. Within a sentence, `textLinkClass` would tear its lines apart.
          <a key={index} href={link.url} target="_blank" rel="noreferrer" className="inline-block py-1 font-medium text-ink underline">
            {link.text}
          </a>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        );
      })}
    </p>
  );
}
