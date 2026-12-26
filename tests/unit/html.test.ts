import { expect, test } from "vitest";
import { textLines } from "@/server/import/html";

test.each([
  ["Hackfleisch <ca. 500 g, gemischt", "Hackfleisch <ca. 500 g, gemischt"],
  ["Teig &lt;ca. 3 mm dick ausrollen", "Teig <ca. 3 mm dick ausrollen"],
  ["Teig <b>dünn</b> (&amp;lt;ca. 3 mm) ausrollen", "Teig dünn (<ca. 3 mm) ausrollen"],
  ["Hitze <80 °C, Eier <3", "Hitze <80 °C, Eier <3"],
  ["Mehl <beliebig>", "Mehl <beliebig>"],
  ["Mehl <ca-Wert, Ei <halb-voll/ganz, Salz <s:o", "Mehl <ca-Wert, Ei <halb-voll/ganz, Salz <s:o"],
])("a smaller-than sign in front of other words stays: %s", (value, text) => expect(textLines(value)).toEqual([text]));

test.each([
  ['<a href="/x">Mehl</a> <BR/>Ei', ["Mehl", "Ei"]],
  ["&lt;p&gt;Mehl&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;", ["Mehl"]],
  // Word leaves its own elements behind.
  ["Mehl<o:p></o:p> und <my-note>Ei</my-note><o:p/>", ["Mehl und Ei"]],
  ["Mehl</unknown> <!-- weg --><!doctype html>", ["Mehl"]],
])("markup goes: %s", (value, lines) => expect(textLines(value)).toEqual(lines));
