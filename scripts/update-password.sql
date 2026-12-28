-- Generate a unique bcrypt hash first: node scripts/gen-hash.js "<strong-password>"
UPDATE public."User"
SET password = 'REPLACE_WITH_BCRYPT_HASH'
WHERE email = 'bizzautoai.solution@gmail.com';
