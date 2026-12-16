const db = require('./db');
const { cabins } = require('./data/cabins');
const { services } = require('./data/services');

function seed() {
  const cabinCount = db.prepare('SELECT COUNT(*) AS n FROM cabins').get().n;
  if (cabinCount === 0) {
    const insert = db.prepare(`
      INSERT INTO cabins
        (id, name, type, description, capacity, capacity_comfort, area, price_per_night, image_url, gallery, features)
      VALUES
        (@id, @name, @type, @description, @capacity, @capacity_comfort, @area, @price_per_night, @image_url, @gallery_json, @features_json)
    `);
    const cabinRows = cabins.map((r) => ({ ...r, gallery_json: JSON.stringify(r.gallery || []), features_json: JSON.stringify(r.features || []) }));
    db.transaction((rows) => rows.forEach((r) => insert.run(r)))(cabinRows);
    console.log(`[seed] cabins: ${cabins.length}`);
  }

  const serviceCount = db.prepare('SELECT COUNT(*) AS n FROM services').get().n;
  if (serviceCount === 0) {
    const insert = db.prepare(`
      INSERT INTO services (id, name, description, price, price_unit, image_url)
      VALUES (@id, @name, @description, @price, @price_unit, @image_url)
    `);
    db.transaction((rows) => rows.forEach((r) => insert.run(r)))(services);
    console.log(`[seed] services: ${services.length}`);
  }
}

module.exports = seed;

// Позволяет запустить `npm run seed` вручную
if (require.main === module) seed();