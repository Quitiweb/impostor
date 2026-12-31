// Palabras del juego. La clave es la categoría: es lo único que ve el impostor.
// Para añadir palabras, basta con escribirlas en la lista que toque.

export const ANDALUZAS = {
  'Comida andaluza': [
    'Salmorejo', 'Gazpacho', 'Pescaíto frito', 'Espeto de sardinas', 'Flamenquín', 'Rabo de toro',
    'Ajoblanco', 'Porra antequerana', 'Tortillita de camarones', 'Boquerones en vinagre', 'Mollete',
    'Pringá', 'Jamón de Jabugo', 'Papas aliñás', 'Migas', 'Picos', 'Berenjenas con miel',
    'Caracoles', 'Aceitunas', 'Serranito', 'Puchero', 'Aceite de oliva', 'Huevos a la flamenca',
  ],
  'Dulces de aquí': [
    'Pestiños', 'Torrijas', 'Tejeringos', 'Mantecado', 'Polvorón', 'Piononos', 'Pastel cordobés',
    'Roscos de vino', 'Tocino de cielo', 'Alfajor', 'Torta de aceite', 'Borrachuelos', 'Gachas',
  ],
  'Habla andaluza': [
    'Bulla', 'Malaje', 'Pisha', 'Quillo', 'Mi arma', 'Fatiga', 'Bajío', 'Chominá', 'Empanao',
    'Arrejuntarse', 'Jartible', 'Saborío', 'Guasa', 'Achuchón', 'Pechá', 'Merdellón',
    'Una mijilla', 'Aliquindoi', 'Tener arte', 'Chapú', 'Regomello',
  ],
  'Fiestas y tradiciones': [
    'Feria de Abril', 'Semana Santa', 'Costalero', 'Nazareno', 'Traje de flamenca', 'Romería del Rocío',
    'Carnaval de Cádiz', 'Chirigota', 'Farolillo', 'Caseta de feria', 'Cruz de mayo', 'Patios de Córdoba',
    'Verdiales', 'Rebujito', 'Saeta', 'Peineta', 'Mantilla', 'Vendimia', 'Zambomba', 'Noche de San Juan',
    'Sombrero cordobés', 'Coche de caballos',
  ],
  'Sitios de Andalucía': [
    'La Alhambra', 'La Giralda', 'La Mezquita', 'Sierra Nevada', 'Doñana', 'La Caleta', 'Triana',
    'Puente de Ronda', 'Caminito del Rey', 'Montilla', 'Pedregalejo', 'Playa de Bolonia', 'Torre del Oro',
    'Cabo de Gata', 'Medina Azahara', 'Plaza de España', 'Calle Larios', 'El Albaicín', 'Guadalquivir',
    'Cuevas de Nerja', 'El Torcal', 'Isla Mágica', 'Peñón de Gibraltar',
  ],
  'Flamenco': [
    'Guitarra', 'Castañuelas', 'Cajón', 'Bulerías', 'Sevillanas', 'Zapateado', 'Tablao', 'Palmas',
    'Abanico', 'Mantón de Manila', 'Quejío', 'Duende', 'Bata de cola', 'Lunares',
  ],
  'Cosas de pueblo': [
    'Botijo', 'Silla al fresco', 'Persiana', 'Brasero', 'Mesa camilla', 'Siesta', 'Cortijo', 'Olivo',
    'Azulejo', 'Cal', 'Patio', 'Geranio', 'Mecedora', 'Alpargatas', 'La panadería', 'Burro', 'Chiringuito',
    'Levante', 'Plaza del pueblo', 'Bodega', 'Jazmín', 'Azahar', 'Chicharra', 'Bata de guatiné', 'Bar de la esquina',
  ],
};

export const GENERALES = {
  'Animales': [
    'Pingüino', 'Jirafa', 'Pulpo', 'Murciélago', 'Canguro', 'Conejo', 'Camaleón', 'Delfín', 'Erizo',
    'Flamenco', 'Tortuga', 'Medusa', 'Lince', 'Búho', 'Hormiga',
  ],
  'Comida': [
    'Pizza', 'Sandía', 'Croqueta', 'Tortilla de patatas', 'Helado', 'Palomitas', 'Paella', 'Hamburguesa',
    'Chocolate', 'Queso', 'Espaguetis', 'Plátano', 'Lentejas', 'Tostada',
  ],
  'Cosas de casa': [
    'Nevera', 'Paraguas', 'Tijeras', 'Almohada', 'Espejo', 'Aspiradora', 'Mando de la tele', 'Escalera',
    'Cepillo de dientes', 'Lavadora', 'Sofá', 'Fregona', 'Llaves', 'Reloj',
  ],
  'Oficios': [
    'Bombero', 'Astronauta', 'Peluquero', 'Payaso', 'Dentista', 'Detective', 'Cocinero', 'Piloto',
    'Pintor', 'Profesor', 'Fontanero', 'Mago', 'Veterinario', 'Cartero',
  ],
  'Lugares': [
    'Playa', 'Biblioteca', 'Aeropuerto', 'Cine', 'Hospital', 'Parque acuático', 'Castillo', 'Supermercado',
    'Zoo', 'Gasolinera', 'Colegio', 'Museo', 'Volcán', 'Desierto',
  ],
  'Deportes y juegos': [
    'Fútbol', 'Ajedrez', 'Parchís', 'Natación', 'Escondite', 'Baloncesto', 'Bolos', 'Karate',
    'Videojuego', 'Patinete', 'Ciclismo', 'Dominó', 'Comba', 'Globo',
  ],
  'Navidad': [
    'Reyes Magos', 'Uvas de la suerte', 'Belén', 'Villancico', 'Turrón', 'Árbol de Navidad', 'Roscón',
    'Cabalgata', 'Lotería', 'Zapatos', 'Camello', 'Carbón', 'Muñeco de nieve', 'Cotillón',
  ],
};

const flatten = (packs) =>
  Object.entries(packs).flatMap(([category, words]) => words.map((word) => ({ category, word })));

const LISTS = { andaluz: flatten(ANDALUZAS), general: flatten(GENERALES) };

/**
 * Elige una palabra que no haya salido en la sala.
 * mode: 'mix' (3 de cada 4 andaluzas), 'andaluz' o 'general'.
 */
export function pickWord(mode, used, rand) {
  const key = mode === 'mix' ? (rand(4) < 3 ? 'andaluz' : 'general') : mode;
  const list = LISTS[key];
  let free = list.filter((w) => !used.has(w.word));
  if (!free.length) {
    list.forEach((w) => used.delete(w.word));
    free = list;
  }
  const chosen = free[rand(free.length)];
  used.add(chosen.word);
  return chosen;
}
