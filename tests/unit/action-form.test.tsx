import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { FormBody } from "@/forms/action-form";
import type { FormState } from "@/forms/form-state";
import { I18nProvider } from "@/i18n/client";
import { messages } from "@/messages";

const t = messages.en;

function render(state: FormState, initial?: Record<string, string>) {
  return renderToStaticMarkup(
    <I18nProvider locale="en" t={t}>
      <FormBody state={state} initial={initial} pending={false} submit="Save">
        {(field) => (
          <>
            <input {...field("email")} />
            <input defaultValue="4" {...field("servings")} />
          </>
        )}
      </FormBody>
    </I18nProvider>,
  );
}

test("an edit form starts with the stored values", () => {
  expect(render({}, { email: "anna@example.ch", servings: "2" })).toMatch(/value="anna@example.ch".*value="2"/);
});

test("a field keeps its own default when the form knows no value", () => {
  expect(render({})).toContain('name="servings" value="4"');
});

test("after an answer, its values replace the stored ones", () => {
  const html = render({ error: "invalidEmail", values: { email: "anna@", servings: "" } }, { email: "anna@example.ch" });
  expect(html).toContain('value="anna@"');
  expect(html).toContain('name="servings" value=""');
});

test("a success is announced", () => {
  expect(render({ success: "saved", values: { email: "new@example.ch" } })).toMatch(
    new RegExp(`role="status".*${t.success.saved}.*value="new@example.ch"`),
  );
});

test("an error whose field is missing is shown above the form", () => {
  expect(render({ error: "invalidCode" })).toMatch(new RegExp(`role="alert".*${t.errors.invalidCode}`));
});

test("a message can name facts, such as a date", () => {
  expect(render({ error: "aiMonth", facts: { date: "1 January" } })).toContain("1 January");
});
