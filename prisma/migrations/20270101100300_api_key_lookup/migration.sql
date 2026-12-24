-- Vague D : retrouver une clé d'API par son préfixe public, avant de connaître l'entreprise, sans contourner la RLS.
-- Une transaction qui déclare app.api_key_prefix ne voit que la ligne de ce préfixe (empreinte SHA-256 d'un secret
-- aléatoire de 192 bits, entreprise et droits) ; les autres clés restent invisibles. Additif : aucune donnée touchée.
CREATE POLICY api_key_prefix_lookup ON api_key FOR SELECT
  USING (prefix = nullif(current_setting('app.api_key_prefix', true), ''));
