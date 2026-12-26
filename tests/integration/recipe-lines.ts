/**
 * Lines as they stand in Swiss, German, English and Spanish recipes, and what the app makes of each. One row:
 *
 * the line | what the AI answers | what the app stores | grams | kcal | result
 *
 * Both readings are amount, unit and food, with "-" for none and "1~1.5" for a range. The results:
 * - sure: counts without a question.
 * - asks: has a suggestion that somebody has to confirm.
 * - no weight: is sure, but the recipe shows that a weight is missing.
 * - open: has no food.
 *
 * This is the state as it is, and not all of it is how it should be. Whoever changes how lines are read sees here
 * what else changes. A row that turns from "asks" to "sure" needs a look at its food and its weight.
 */
export const EVERYDAY_LINES = `
2 EL Bratbutter                                       | 2 el Bratbutter            | 2 el Bratbutter                     |    27 |  239 | sure
1,5 dl Vollrahm                                       | 1.5 dl Vollrahm            | 1.5 dl Vollrahm                     |   150 |  501 | sure
600 g Kalbfleisch, geschnetzelt                       | 600 g Kalbsgeschnetzeltes  | 600 g Kalbsgeschnetzeltes           |   600 |  588 | asks
250 g Champignons, in Scheiben                        | 250 g Champignon           | 250 g Champignon                    |   250 |   63 | sure
1 dl Weisswein                                        | 1 dl Weisswein             | 1 dl Weisswein                      |    99 |   71 | sure
2 dl Fleischbouillon                                  | 2 dl Fleischbouillon       | 2 dl Fleischbouillon, zubereitet    |   202 |   10 | asks
800 g mehligkochende Kartoffeln                       | 800 g Kartoffel            | 800 g Kartoffel                     |   800 |  608 | sure
200 g Gruyère, gerieben                               | 200 g Gruyère              | 200 g Greyerzer                     |   200 |  788 | sure
3 dl Milch                                            | 3 dl Milch                 | 3 dl Milch                          |   309 |  182 | sure
¾ TL Salz                                             | 0.75 tl Salz               | 0.75 tl Salz                        |   4.5 |    0 | sure
wenig Muskat                                          | - - Muskatnuss (to_taste)  | - - Muskatnuss                      |     - |    0 | sure
4 Cervelats                                           | 4 - Cervelat               | 4 - Cervelat                        |   400 |  996 | sure
1 Bund Schnittlauch, fein geschnitten                 | 1 bund Schnittlauch        | 1 bund Schnittlauch                 |    20 |    6 | sure
2 Rüebli, in Würfeli                                  | 2 - Karotte                | 2 - Karotte                         |   160 |   67 | sure
2 Stangen Lauch, in Ringen                            | 2 stueck Lauch             | 2 stueck Lauch                      |   400 |  128 | sure
400 g Hörnli                                          | 400 g Hörnli               | 400 g Teigwaren                     |   400 | 1412 | asks
1 Büchse gehackte Pelati, ca. 400 g                   | 400 g Pelati               | 400 g Pelati                        |   400 |   88 | sure
300 g Hackfleisch (Rind)                              | 300 g Rindshackfleisch     | 300 g Rindshackfleisch              |   300 |  624 | sure
1 Pack Blätterteig, rechteckig ausgewallt             | 1 packung Blätterteig      | 1 packung Blätterteig, ungebacken   |   320 | 1232 | asks
150 g Speckwürfeli                                    | 150 g Speckwürfel          | 150 g Kochspeck                     |   150 |  483 | asks
500 g Magerquark                                      | 500 g Magerquark           | 500 g Magerquark                    |   500 |  305 | sure
1 Päckli Vanillezucker                                | 1 packung Vanillezucker    | 1 packung Zucker                    |     - |    0 | asks
1 Zitrone, nur Saft                                   | 1 - Zitrone                | 1 - Zitrone                         |    80 |   19 | asks
1.5 kg Rindsragout                                    | 1.5 kg Rindsragout         | 1.5 kg Rindsvoressen                |  1500 | 1455 | sure
0,5 l Milch                                           | 0.5 l Milch                | 0.5 l Milch                         |   515 |  304 | sure
1 ½ dl Wasser                                         | 1.5 dl Wasser              | 1.5 dl Wasser                       |   150 |    0 | sure
3/4 l Gemüsebouillon                                  | 0.75 l Gemüsebouillon      | 0.75 l Gemüsebouillon, zubereitet   | 757.5 |   45 | asks
1-1,5 kg Poulet, ganz                                 | 1~1.5 kg Poulet            | 1~1.5 kg Poulet, ganz               |  1250 | 2100 | sure
2 x 125 g Mozzarella                                  | 250 g Mozzarella           | 250 g Mozzarella                    |   250 |  640 | sure
1 gehäufter EL Zucker                                 | 1 el Zucker                | 1 el Zucker                         | 12.75 |   51 | sure
500 g Rinderhackfleisch                               | 500 g Rindshackfleisch     | 500 g Rindshackfleisch              |   500 | 1040 | sure
250 ml Sahne                                          | 250 ml Rahm                | 250 ml Vollrahm                     |   250 |  835 | sure
2 Paprikaschoten, rot                                 | 2 - rote Peperoni          | 2 - Peperoni, rot                   |   320 |  102 | sure
1 Pck. Backpulver                                     | 1 packung Backpulver       | 1 packung Backpulver                |     - |    0 | sure
3 EL Tomatenmark                                      | 3 el Tomatenpüree          | 3 el Tomatenpüree                   |  49.5 |   38 | sure
1 TL Paprikapulver, edelsüß                           | 1 tl Paprika               | 1 tl Paprikapulver                  |   2.5 |    9 | asks
2 Möhren                                              | 2 - Karotte                | 2 - Karotte                         |   160 |   67 | sure
125 g Butter, weich                                   | 125 g Butter               | 125 g Butter                        |   125 |  933 | sure
½ Würfel Hefe (ca. 20 g)                              | 20 g Hefe                  | 20 g Hefe                           |    20 |   19 | asks
1/2 l Gemüsebrühe                                     | 0.5 l Gemüsebouillon       | 0.5 l Gemüsebouillon, zubereitet    |   505 |   30 | asks
3 Eier (Größe M)                                      | 3 - Ei                     | 3 - Ei                              |   165 |  231 | sure
3 tbsp extra virgin olive oil                         | 3 el Olivenöl              | 3 el Olivenöl                       |  41.4 |  373 | sure
1 lb ground beef                                      | 454 g Rindshackfleisch     | 454 g Rindshackfleisch              |   454 |  944 | sure
1 cup milk                                            | 240 ml Milch               | 240 ml Milch                        | 247.2 |  146 | asks
400g tin chopped tomatoes                             | 400 g gehackte Tomaten     | 400 g Pelati                        |   400 |   88 | asks
1 large onion, finely chopped                         | 1 - Zwiebel                | 1 - Zwiebel                         |   100 |   39 | sure
8 oz spaghetti                                        | 224 g Spaghetti            | 224 g Teigwaren                     |   224 |  791 | asks
200ml double cream                                    | 200 ml Rahm                | 200 ml Vollrahm                     |   200 |  668 | asks
3 large eggs                                          | 3 - Ei                     | 3 - Ei                              |   165 |  231 | sure
1/2 stick unsalted butter                             | - - Butter                 | - - Butter                          |     - |    0 | asks
1 1/2 cups all-purpose flour                          | 360 ml Weissmehl           | 360 ml Mehl                         |   216 |  743 | asks
1 tbsp honey                                          | 1 el Honig                 | 1 el Honig                          | 21.45 |   66 | sure
3 dientes de ajo picados                              | 3 zehe Knoblauch           | 3 zehe Knoblauch                    |    12 |   13 | sure
1 cebolla grande                                      | 1 - Zwiebel                | 1 - Zwiebel                         |   100 |   39 | sure
300 g de arroz bomba                                  | 300 g Reis                 | 300 g Reis                          |   300 | 1056 | asks
3 cucharadas de aceite de oliva                       | 3 el Olivenöl              | 3 el Olivenöl                       |  41.4 |  373 | sure
1 pimiento rojo                                       | 1 - rote Peperoni          | 1 - Peperoni, rot                   |   160 |   51 | sure
1 cucharadita de pimentón dulce                       | 1 tl Paprika               | 1 tl Paprikapulver                  |   2.5 |    9 | sure
500 g de pechuga de pollo                             | 500 g Pouletbrust          | 500 g Pouletbrust                   |   500 |  535 | sure
1 litro de caldo de pollo                             | 1 l Hühnerbouillon         | 1 l Hühnerbouillon, zubereitet      |  1010 |   51 | asks
2 huevos                                              | 2 - Ei                     | 2 - Ei                              |   110 |  154 | sure
sal y pimienta al gusto                               | - - Salz (to_taste)        | - - Salz                            |     - |    0 | asks
250 ml de leche                                       | 250 ml Milch               | 250 ml Milch                        | 257.5 |  152 | sure
medio limón                                           | 0.5 - Zitrone              | 0.5 - Zitrone                       |    40 |   10 | asks
1/2 kg de patatas                                     | 0.5 kg Kartoffel           | 0.5 kg Kartoffel                    |   500 |  380 | sure
2-3 EL Olivenöl                                       | 2~3 el Olivenöl            | 2~3 el Olivenöl                     |  34.5 |  311 | sure
ca. 300 g Blattspinat                                 | 300 g Spinat               | 300 g Spinat                        |   300 |   75 | sure
2 EL Mehl                                             | 2 el Mehl                  | 2 el Mehl                           |    18 |   62 | sure
2 m.-große Zwiebel(n)                                 | 2 - Zwiebel                | 2 - Zwiebel                         |   200 |   78 | sure
1 TL, gestr. Salz                                     | 1 tl Salz                  | 1 tl Salz                           |     6 |    0 | sure
1 EL, gehäuft Mehl                                    | 1 el Mehl                  | 1 el Mehl                           |     9 |   31 | sure
400 g Tomate(n), passierte                            | 400 g passierte Tomaten    | 400 g Pelati                        |   400 |   88 | asks
1 kl. Dose/n Mais                                     | 1 dose Mais                | 1 dose Zuckermais (Konserve)        |   285 |  299 | asks
1 Zehe/n Knoblauch                                    | 1 zehe Knoblauch           | 1 zehe Knoblauch                    |     4 |    4 | sure
n. B. Salz und Pfeffer                                | - - Salz (to_taste)        | - - Salz                            |     - |    0 | asks
1 Becher Schmand                                      | 1 - Schmand                | 1 - Sauerrahm                       |     - |    0 | asks
1 Bund Suppengrün                                     | 1 bund Suppengrün          | 1 bund -                            |     - |    0 | open
1 großes Ei(er)                                       | 1 - Ei                     | 1 - Ei                              |    55 |   77 | sure
500 g Hackfleisch, gemischt                           | 500 g Hackfleisch gemischt | 500 g Gehacktes, gemischt           |   500 |  915 | sure
1 Würfel Gemüsebrühe                                  | 1 stueck Gemüsebouillon    | 1 stueck Gemüsebouillon, zubereitet |     - |    0 | asks
2 rote Paprika                                        | 2 - rote Peperoni          | 2 - Peperoni, rot                   |   320 |  102 | sure
1 TL Paprika edelsüss                                 | 1 tl Paprika               | 1 tl Paprikapulver                  |   2.5 |    9 | sure
1 Paprika                                             | 1 - Peperoni               | 1 - Peperoni, rot                   |   160 |   51 | asks
200 g Bohnen                                          | 200 g Bohne                | 200 g Bohne, grün                   |   200 |   64 | asks
250 g Kichererbsen (aus der Dose)                     | 250 g Kichererbse          | 250 g Kichererbsen, gekocht         |   250 |  328 | asks
2 Dosen Thunfisch im eigenen Saft                     | 2 dose Thon                | 2 dose Thon im Wasser               |   220 |  240 | sure
1 große Dose Tomaten                                  | 1 dose Tomate              | 1 dose Pelati                       |   400 |   88 | asks
1 Glas Pesto (190 g)                                  | 190 g Pesto                | 190 g Pesto, grün                   |   190 |  828 | asks
300 g gekochter Schinken                              | 300 g Kochschinken         | 300 g Hinterschinken                |   300 |  312 | sure
2 Hähnchenbrustfilets (à ca. 180 g)                   | 360 g Pouletbrust          | 360 g Pouletbrust                   |   360 |  385 | sure
1 Poulet (ca. 1,2 kg)                                 | 1.2 kg Poulet              | 1.2 kg Poulet, ganz                 |  1200 | 2016 | asks
4 Pouletschenkel (ca. 800 g)                          | 800 g Pouletschenkel       | 800 g Pouletschenkel mit Haut       |   800 | 1304 | asks
ein halbes Pfund Butter                               | 250 g Butter               | 250 g Butter                        |   250 | 1865 | sure
1,250 kg Kartoffeln                                   | 1.25 kg Kartoffel          | 1.25 kg Kartoffel                   |  1250 |  950 | asks
1/2-1 TL Zimt                                         | 0.5~1 tl Zimt              | 0.5~1 tl Zimt                       |  1.88 |    6 | sure
4 cl Rum                                              | 40 ml Rum                  | 40 ml Rum                           |    38 |   89 | sure
1 Msp. Zimt                                           | 1 prise Zimt               | 1 prise Zimt                        |   0.5 |    2 | sure
500 ml Milch (3,5 % Fett)                             | 500 ml Vollmilch           | 500 ml Vollmilch, pasteurisiert     |   515 |  350 | asks
Butter 125 g                                          | 125 g Butter               | 125 g Butter                        |   125 |  933 | sure
100 g Zucker + 2 EL                                   | 100 g Zucker               | 100 g Zucker                        |   100 |  400 | asks
1 l Öl zum Frittieren                                 | 1 l Öl                     | 1 l Rapsöl                          |   920 |    0 | asks
3 EL Öl zum Anbraten                                  | 3 el Öl                    | 3 el Rapsöl                         |  41.4 |  373 | asks
100 g Butter für die Form                             | 100 g Butter               | 100 g Butter                        |   100 |  746 | asks
1 EL Crème fraîche                                    | 1 el Crème fraîche         | 1 el Sauerrahm                      |  14.7 |   49 | sure
2 dl Reis                                             | 2 dl Reis                  | 2 dl Reis                           |   170 |  598 | sure
500 ml passierte Tomaten                              | 500 ml passierte Tomaten   | 500 ml Pelati                       |     - |    0 | asks
6 Scheiben Toastbrot                                  | 6 stueck Toastbrot         | 6 stueck Toastbrot                  |   150 |  401 | asks
2 Scheiben Schinken                                   | 2 stueck Schinken          | 2 stueck Hinterschinken             |     - |    0 | asks
1 Knoblauch                                           | 1 - Knoblauch              | 1 - Knoblauch                       |     - |    0 | no weight
1 kleine Zucchini                                     | 1 - Zucchetti              | 1 - Zucchetti                       |   200 |   34 | sure
1 Salatgurke                                          | 1 - Gurke                  | 1 - Gurke                           |   400 |   48 | sure
2 Äpfel                                               | 2 - Apfel                  | 2 - Apfel                           |   300 |  156 | sure
1 Bund Frühlingszwiebeln                              | 1 bund Frühlingszwiebel    | 1 bund Zwiebel                      |     - |    0 | asks
8 Tranchen Bratspeck                                  | 8 stueck Bratspeck         | 8 stueck Kochspeck                  |     - |    0 | asks
150 g rote Linsen                                     | 150 g rote Linse           | 150 g Rote Linsen                   |   150 |  488 | asks
150 g Couscous                                        | 150 g Couscous             | 150 g Couscous                      |   150 |  521 | sure
500 g Gnocchi                                         | 500 g Gnocchi              | 500 g Kartoffelgnocchi, gekocht     |   500 |  885 | asks
250 g Spätzli                                         | 250 g Spätzli              | 250 g Spätzli, gekocht              |   250 |  365 | asks
500 g Spinat, tiefgekühlt                             | 500 g Spinat               | 500 g Spinat                        |   500 |  125 | asks
200 g TK-Erbsen                                       | 200 g Erbse                | 200 g Erbse, grün, tiefgekühlt      |   200 |  162 | asks
100 g dunkle Schokolade                               | 100 g dunkle Schokolade    | 100 g Dunkle Schokolade             |   100 |  537 | sure
50 g gemahlene Mandeln                                | 50 g gemahlene Mandel      | 50 g Mandel                         |    50 |  312 | asks
1 Dose Kichererbsen (Abtropfgewicht 240 g)            | 240 g Kichererbse          | 240 g Kichererbsen, gekocht         |   240 |  314 | asks
1 Schuss Rotwein                                      | - - Rotwein                | - - Rotwein                         |     - |    0 | asks
5 Blatt Gelatine                                      | 5 stueck Gelatine          | 5 stueck -                          |     - |    0 | open
1 Stück Ingwer (ca. 2 cm)                             | 1 stueck Ingwer            | 1 stueck Ingwer                     |     - |    0 | asks
40 g Butter, flüssig, ausgekühlt                      | 40 g Butter                | 40 g Butter                         |    40 |  298 | asks
1 Eigelb                                              | 1 - Eigelb                 | 1 - Eigelb                          |    18 |   63 | sure
Saft von ½ Zitrone                                    | 0.5 - Zitronensaft         | 0.5 - Zitronensaft                  |     - |    0 | asks
3 Peperoncini                                         | 3 - Peperoncino            | 3 - Chili                           |     - |    0 | asks
1 Prise(n) Zucker                                     | 1 prise Zucker             | 1 prise Zucker                      |   0.5 |    2 | sure
250 g Mehl (Type 550)                                 | 250 g Mehl                 | 250 g Mehl                          |   250 |  860 | sure
500 g festkochende Kartoffeln, geschält und gewürfelt | 500 g Kartoffel            | 500 g Kartoffel                     |   500 |  380 | sure
2 Tomaten, gewürfelt                                  | 2 - Tomate                 | 2 - Tomate                          |   200 |   42 | sure
1 EL Zucker                                           | 1 el Zucker                | 1 el Zucker                         | 12.75 |   51 | sure
1 TL Honig                                            | 1 tl Honig                 | 1 tl Honig                          |  7.15 |   22 | sure
2 TL Senf                                             | 2 tl Senf                  | 2 tl Senf                           |  10.5 |   13 | sure
300 g Tofu                                            | 300 g Tofu                 | 300 g Tofu                          |   300 |  444 | sure
2 Zweige Rosmarin                                     | 2 stueck Rosmarin          | 2 stueck Rosmarin                   |     6 |    4 | asks
1 Lorbeerblatt                                        | 1 - Lorbeerblatt           | 1 - Lorbeerblatt                    |     - |    0 | sure
3 dl Halbrahm                                         | 3 dl Halbrahm              | 3 dl Halbrahm                       |   303 |  830 | sure
1 Beutel Reibkäse (ca. 130 g)                         | 130 g Reibkäse             | 130 g Reibkäse                      |   130 |  520 | sure
`;

/** Percentages, sizes of cans, heaped and level spoons, couscous, bulgur, tahini and water. */
export const TRICKY_LINES = `
500 ml Milch (1,5 % Fett)            | 500 ml Milch            | 500 ml Milch                           |   515 |  304 | asks
200 g Joghurt 1,5 % Fett             | 200 g Joghurt           | 200 g Joghurt                          |   200 |  132 | asks
250 g Magerquark (0,3 % Fett)        | 250 g Magerquark        | 250 g Magerquark                       |   250 |  153 | asks
200 g Crème fraîche (30 % Fett)      | 200 g Crème fraîche     | 200 g Sauerrahm                        |   200 |  672 | asks
150 g Frischkäse, 0,2 % Fett         | 150 g Frischkäse        | 150 g Frischkäse, Doppelrahm           |   150 |  527 | asks
100 g Schokolade, mind. 70 % Kakao   | 100 g Dunkle Schokolade | 100 g Dunkle Schokolade                |   100 |  537 | asks
2,5 dl Rahm                          | 2.5 dl Rahm             | 2.5 dl Vollrahm                        |   250 |  835 | sure
1,5 kg Kartoffeln, mehligkochend     | 1.5 kg Kartoffeln       | 1.5 kg Kartoffel                       |  1500 | 1140 | sure
0,5 l Milch                          | 0.5 l Milch             | 0.5 l Milch                            |   515 |  304 | sure
1 1/2 EL Mehl Type 550               | 1.5 el Mehl             | 1.5 el Weizenmehl, Typ 550             |  13.5 |   46 | sure
300 g Hackfleisch (max. 20 % Fett)   | 300 g Hackfleisch       | 300 g Rindshackfleisch                 |   300 |  624 | asks
3,5 dl Milch, 3,5 %                  | 3.5 dl Milch            | 3.5 dl Milch                           | 360.5 |  213 | asks
1 Becher Joghurt (150 g, 3,8 % Fett) | 1 - Joghurt             | 150 g Joghurt                          |   150 |   99 | asks
2 EL Essig (5 % Säure)               | 2 el Essig              | 2 el Essig                             |  30.3 |    6 | asks
1 große Dose Kichererbsen            | 1 dose Kichererbsen     | 1 dose Kichererbsen, gekocht           |   250 |  328 | asks
1 grosse Dose Kichererbsen           | 1 dose Kichererbsen     | 1 dose Kichererbsen, gekocht           |   250 |  328 | asks
1 Dose Kichererbsen, groß            | 1 dose Kichererbsen     | 1 dose Kichererbsen, gekocht           |   250 |  328 | asks
1 Dose Kichererbsen (gross)          | 1 dose Kichererbsen     | 1 dose Kichererbsen, gekocht           |   250 |  328 | asks
1 Dose Tomaten, groß                 | 1 dose Pelati           | 1 dose Pelati                          |   400 |   88 | asks
1 kleine Dose Mais                   | 1 dose Mais             | 1 dose Zuckermais (Konserve)           |   285 |  299 | asks
1 Dose Mais, klein                   | 1 dose Mais             | 1 dose Zuckermais (Konserve)           |   285 |  299 | asks
2 große Zwiebeln                     | 2 - Zwiebel             | 2 - Zwiebel                            |   200 |   78 | sure
1 großes Glas Kichererbsen           | 1 - Kichererbsen        | 1 - Kichererbsen, gekocht              |     - |    0 | asks
1 Dose Kokosmilch, klein (165 ml)    | 1 dose Kokosmilch       | 165 ml Kokosmilch                      | 168.3 |  360 | asks
1 gr. Dose Thunfisch                 | 1 dose Thunfisch        | 1 dose Thon im Wasser                  |   110 |  120 | asks
1 Dose geschälte Tomaten (800 g)     | 1 dose Pelati           | 800 g Pelati                           |   800 |  176 | sure
1 große Aubergine                    | 1 - Aubergine           | 1 - Aubergine                          |   300 |   63 | sure
1 Stück Ingwer, daumengroß           | 1 stueck Ingwer         | 1 stueck Ingwer                        |     - |    0 | asks
1 walnussgroßes Stück Ingwer         | 1 stueck Ingwer         | 1 - Ingwer                             |     - |    0 | asks
2 gehäufte TL Backpulver             | 2 tl Backpulver         | 2 tl Backpulver                        |     - |    0 | sure
1 geh. EL Mehl                       | 1 el Mehl               | 1 el Mehl                              |     9 |   31 | sure
2 EL Zucker, gehäuft                 | 2 el Zucker             | 2 el Zucker                            |  25.5 |  102 | sure
1 gestrichener TL Salz               | 1 tl Salz               | 1 tl Salz                              |     6 |    0 | sure
1 gestr. TL Natron                   | 1 tl Natron             | 1 tl Natron                            |     - |    0 | sure
3 EL, gehäuft Kakaopulver            | 3 el Kakaopulver        | 3 el Kakaopulver                       |    18 |   68 | sure
1 TL, gehäuft Speisestärke           | 1 tl Maisstärke         | 1 tl Maisstärke                        |     3 |   11 | sure
2 heaped tbsp flour                  | 2 el Mehl               | 2 el Mehl                              |    18 |   62 | sure
1 heaping tsp baking powder          | 1 tl Backpulver         | 1 tl Backpulver                        |     - |    0 | sure
2 cucharadas colmadas de azúcar      | 2 el Zucker             | 2 el Zucker                            |  25.5 |  102 | sure
1 cucharadita rasa de sal            | 1 tl Salz               | 1 tl Salz                              |     6 |    0 | sure
1 m.-große Karotte(n)                | 1 - Karotte             | 1 - Karotte                            |    80 |   34 | sure
3 m.-große Kartoffel(n)              | 3 - Kartoffel           | 3 - Kartoffel                          |   360 |  274 | sure
1 kl. Zwiebel(n)                     | 1 - Zwiebel             | 1 - Zwiebel                            |   100 |   39 | sure
2 gr. Tomate(n)                      | 2 - Tomate              | 2 - Tomate                             |   200 |   42 | sure
1 gehäufter Teller Spinat            | 1 - Spinat              | 1 - Spinat                             |     - |    0 | asks
200 g Couscous                       | 200 g Couscous          | 200 g Couscous                         |   200 |  694 | sure
250 g Bulgur                         | 250 g Bulgur            | 250 g Bulgur                           |   250 |  818 | sure
2 EL Tahini                          | 2 el Tahini             | 2 el Tahini                            |  31.5 |  208 | sure
2 EL Tahin                           | 2 el Tahini             | 2 el Tahini                            |  31.5 |  208 | sure
3 EL Sesampaste                      | 3 el Sesampaste         | 3 el Tahini                            | 47.25 |  312 | sure
1 dl Couscous                        | 1 dl Couscous           | 1 dl Couscous                          |    75 |  260 | sure
1 Tasse Bulgur                       | 1 - Bulgur              | 1 - Bulgur                             |     - |    0 | asks
200 g Couscous, gekocht              | 200 g Couscous          | 200 g Couscous-Körner, gekocht         |   200 |  316 | asks
150 g gekochter Couscous             | 150 g Couscous          | 150 g Couscous-Körner, gekocht         |   150 |  237 | asks
200 g Vollkorncouscous               | 200 g Couscous          | 200 g Couscous                         |   200 |  694 | asks
150 g Perlcouscous                   | 150 g Couscous          | 150 g Couscous                         |   150 |  521 | asks
200 g Instant-Couscous               | 200 g Couscous          | 200 g Couscous                         |   200 |  694 | sure
250 g Bulgur, fein                   | 250 g Bulgur            | 250 g Bulgur                           |   250 |  818 | sure
1 cup bulgur wheat                   | 1 - Bulgur              | 1 - Bulgur                             |     - |    0 | asks
200 g cuscús                         | 200 g Couscous          | 200 g Couscous                         |   200 |  694 | sure
2 cucharadas de tahini               | 2 el Tahini             | 2 el Tahini                            |  31.5 |  208 | sure
2 tbsp sesame paste                  | 2 el Tahini             | 2 el Tahini                            |  31.5 |  208 | sure
100 g Sesam                          | 100 g Sesam             | 100 g Sesam                            |   100 |  660 | sure
1 EL Sesamöl                         | 1 el Sesamöl            | 1 el Sesamöl                           |  13.8 |  124 | sure
250 g Taboulé                        | 250 g Taboulé           | 250 g Taboulé, zubereitet (mit Bulgur) |   250 |  275 | asks
200 g Ebly                           | 200 g Weizen            | 200 g Weizen, ganzes Korn              |   200 |  654 | asks
100 g Hartweizengriess               | 100 g Hartweizengriess  | 100 g Hartweizengriess                 |   100 |  347 | sure
1 l Wasser                           | 1 l Wasser              | 1 l Wasser                             |  1000 |    0 | sure
5 dl Mineralwasser mit Kohlensäure   | 5 dl Mineralwasser      | 5 dl Mineralwasser                     |   500 |    0 | sure
2 dl Mineralwasser                   | 2 dl Mineralwasser      | 2 dl Mineralwasser                     |   200 |    0 | sure
3 dl Leitungswasser                  | 3 dl Wasser             | 3 dl Wasser                            |   300 |    0 | sure
1 l Salzwasser                       | 1 l Wasser              | 1 l Wasser                             |  1000 |    0 | asks
2 dl Wasser, lauwarm                 | 2 dl Wasser             | 2 dl Wasser                            |   200 |    0 | sure
1 l kochendes Wasser                 | 1 l Wasser              | 1 l Wasser                             |  1000 |    0 | asks
500 ml sparkling water               | 500 ml Mineralwasser    | 500 ml Mineralwasser                   |   500 |    0 | sure
1 l Gemüsebouillon                   | 1 l Gemüsebouillon      | 1 l Gemüsebouillon, zubereitet         |  1010 |   61 | asks
1 dl Kokoswasser                     | 1 dl Kokoswasser        | 1 dl Kokoswasser                       |     - |    0 | no weight
2 EL Rosenwasser                     | 2 el Rosenwasser        | 2 el Wasser                            |    30 |    0 | asks
1 l Tonic Water                      | 1 l Tonic Water         | 1 l Wasser                             |  1000 |    0 | asks
200 ml agua                          | 200 ml Wasser           | 200 ml Wasser                          |   200 |    0 | sure
1 Thon im Wasser (Dose)              | 1 dose Thon im Wasser   | 1 - Thon im Wasser                     |     - |    0 | asks
Eiswasser                            | - - Wasser              | - - Wasser                             |     - |    0 | asks
1 l Sprudelwasser                    | 1 l Mineralwasser       | 1 l Mineralwasser                      |  1000 |    0 | sure
3 dl Wasser mit Kohlensäure          | 3 dl Mineralwasser      | 3 dl Mineralwasser                     |   300 |    0 | asks
`;
