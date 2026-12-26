-- "Milch (3,5 % Fett)" and "Milch (1,5 % Fett)" were both remembered as "milch 5 fett", so nobody knows which one was
-- meant. Two numbers in a row come from "3.5 %", which was read whole, and the type of a flour is no percentage.
DELETE FROM "food_name" WHERE "wording" ~ '(^|[^0-9] )[0-9]{1,2}( [^0-9]|$)' AND "wording" !~ '(^| )typ [0-9]';
