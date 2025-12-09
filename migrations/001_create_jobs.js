exports.up = function(knex) {
  return knex.schema.createTable('jobs', function(table) {
    table.increments('id').primary();
    table.text('resumeHtml').notNullable();
    table.string('fileName').notNullable();
    table.string('jobTitle').notNullable();
    table.string('companyName').notNullable();
    table.string('jobLocation').notNullable();
    table.string('jobLink');
    table.timestamps(true, true);
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('jobs');
};

