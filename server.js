require('dotenv').config();
const express = require('express');
const knex = require('knex');
const knexConfig = require('./knexfile');
const app = express();
const PORT = process.env.PORT || 3000;
const env = process.env.NODE_ENV || 'development';
const db = knex(knexConfig[env]);

app.use(express.json());

// ============================================
// JOB MANAGEMENT ENDPOINTS
// ============================================

// Create a new job
app.post('/jobs', async (req, res) => {
  console.log('Received request to create job:', req.body);
  try {
    const { resumeHtml, fileName, jobTitle, companyName, jobLocation, jobLink } = req.body;
    
    if (!resumeHtml || !fileName || !jobTitle || !companyName || !jobLocation) {
      return res.status(400).json({ 
        error: 'Missing required fields: resumeHtml, fileName, jobTitle, companyName, jobLocation' 
      });
    }

    const [id] = await db('jobs').insert({
      resumeHtml,
      fileName,
      jobTitle,
      companyName,
      jobLocation,
      jobLink: jobLink || null,
      status: 'incomplete'
    });

    const job = await db('jobs').where({ id }).first();
    res.status(201).json(job);
  } catch (error) {
    console.error('Error creating job:', error);
    res.status(500).json({ error: 'Failed to create job' });
  }
});

// Get all jobs
app.get('/jobs', async (req, res) => {
  try {
    const jobs = await db('jobs').select('*').orderBy('created_at', 'desc');
    res.json(jobs);
  } catch (error) {
    console.error('Error fetching jobs:', error);
    res.status(500).json({ error: 'Failed to fetch jobs' });
  }
});

// Get a single job by ID
app.get('/jobs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const job = await db('jobs').where({ id }).first();
    
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    
    res.json(job);
  } catch (error) {
    console.error('Error fetching job:', error);
    res.status(500).json({ error: 'Failed to fetch job' });
  }
});

// Update a job
app.put('/jobs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { resumeHtml, fileName, jobTitle, companyName, jobLocation, jobLink, status } = req.body;
    
    const existingJob = await db('jobs').where({ id }).first();
    if (!existingJob) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const updateData = {};
    if (resumeHtml !== undefined) updateData.resumeHtml = resumeHtml;
    if (fileName !== undefined) updateData.fileName = fileName;
    if (jobTitle !== undefined) updateData.jobTitle = jobTitle;
    if (companyName !== undefined) updateData.companyName = companyName;
    if (jobLocation !== undefined) updateData.jobLocation = jobLocation;
    if (jobLink !== undefined) updateData.jobLink = jobLink;
    if (status !== undefined) updateData.status = status;

    await db('jobs').where({ id }).update(updateData);
    
    const updatedJob = await db('jobs').where({ id }).first();
    res.json(updatedJob);
  } catch (error) {
    console.error('Error updating job:', error);
    res.status(500).json({ error: 'Failed to update job' });
  }
});

// Delete a job
app.delete('/jobs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const job = await db('jobs').where({ id }).first();
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    await db('jobs').where({ id }).del();
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting job:', error);
    res.status(500).json({ error: 'Failed to delete job' });
  }
});

// ============================================
// HEALTH CHECK
// ============================================

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// ============================================
// SERVER STARTUP
// ============================================

app.listen(PORT, () => {
  console.log(`AI Job Finder server is running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Jobs API: http://localhost:${PORT}/jobs`);
});

