import { expect, test } from "vitest";
import { pluralOf } from "../../scripts/foods/plurals";

test.each([
  ["Poireau", "Poireaux"], ["Eau", "Eaux"], ["Chou", "Choux"], ["Chou-fleur", "Chou-fleurs"], ["Carotte", "Carottes"], ["Haricot vert", "Haricots verts"], ["Filet de poulet", "Filets de poulet"],
  ["Pomme de terre", "Pommes de terre"], ["Pain au beurre", "Pains au beurre"], ["Gousse d’ail", "Gousses d’ail"], ["Poivron rouge, cuit", "Poivrons rouges, cuit"], ["Fromage bleu", "Fromages bleus"],
])("several of %s are %s in French", (one, many) => expect(pluralOf(one, "fr")).toBe(many));
test.each(["Noix", "Radis", "Riz", "Petits pois"])("%s stay the same in French", (name) => expect(pluralOf(name, "fr")).toBeNull());

test.each([
  ["Cipolla", "Cipolle"], ["Pomodoro", "Pomodori"], ["Finocchio", "Finocchi"], ["Fungo", "Funghi"], ["Fico", "Fichi"], ["Zucca", "Zucche"], ["Acciuga", "Acciughe"], ["Arancia", "Arance"], ["Ciliegia", "Ciliegie"],
  ["Uovo", "Uova"], ["Asparago", "Asparagi"], ["Limone", "Limoni"], ["Noce", "Noci"], ["Pesce", "Pesci"], ["Cavolfiore", "Cavolfiori"], ["Peperone rosso", "Peperoni rossi"], ["Cipolla bianca", "Cipolle bianche"],
  ["Fagiolino verde", "Fagiolini verdi"], ["Petto di pollo", "Petti di pollo"], ["Fagiolo dall’occhio", "Fagioli dall’occhio"], ["Yogurt biologico", "Yogurt biologici"], ["Spicchio d’aglio", "Spicchi d’aglio"],
])("several of %s are %s in Italian", (one, many) => expect(pluralOf(one, "it")).toBe(many));
// Those in the plural already, and "paste", which means something else in half of the languages.
test.each(["Yogurt", "Caffè", "Lenticchie", "More", "Olive verdi", "Ceci", "Pasta"])("%s stay the same in Italian", (name) => expect(pluralOf(name, "it")).toBeNull());

test("the search takes the plurals of the other languages back by itself", () => {
  expect([pluralOf("Onion", "en"), pluralOf("Cebolla", "es")]).toEqual([null, null]);
});
