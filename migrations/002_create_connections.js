exports.up = function(knex) {
  return knex.schema.createTable('connections', function(table) {
    table.increments('id').primary();
    table.string('personName').notNullable();
    table.string('status').notNullable();
    table.timestamps(true, true);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('connections');
};


