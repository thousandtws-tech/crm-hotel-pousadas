-- Apenas novas escolhas explícitas. Reservas anteriores permanecem NULL.
CREATE TYPE reserva_pagamento_site AS ENUM ('recepcao', 'pix');
ALTER TABLE reserva ADD COLUMN pagamento_site reserva_pagamento_site;
