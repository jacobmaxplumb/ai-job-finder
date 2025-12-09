exports.up = function(knex) {
  return knex.schema.table('jobs', function(table) {
    table.string('status');
  });
};

exports.down = function(knex) {
  return knex.schema.table('jobs', function(table) {
    table.dropColumn('status');
  });
};


