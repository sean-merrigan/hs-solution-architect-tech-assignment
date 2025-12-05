require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = 3001;

// HubSpot API configuration (MOVE THESE UP)
const HUBSPOT_API_BASE = 'https://api.hubapi.com';
const HUBSPOT_TOKEN = process.env.HUBSPOT_ACCESS_TOKEN;

// Validate token on startup
if (!HUBSPOT_TOKEN) {
  console.error('❌ ERROR: HUBSPOT_ACCESS_TOKEN not found in .env file');
  console.error('Please create a .env file and add your HubSpot Private App token');
  process.exit(1);
}

// OpenAI config
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

if (!OPENAI_API_KEY) {
  console.warn('⚠️ OPENAI_API_KEY not set. AI features will be disabled.');
}

// Middleware
app.use(cors());
app.use(express.json());

app.post('/api/ai/contact-summary', async (req, res) => {
  if (!OPENAI_API_KEY) {
    return res.status(500).json({
      error: 'AI not configured',
      details: {
        message: 'OPENAI_API_KEY is not set on the server',
      },
    });
  }

  const body = req.body || {};
  const { contactId } = body;

  if (!contactId) {
    return res.status(400).json({
      error: 'Missing contactId',
      details: {
        message:
          'You must provide a contactId in the JSON body, e.g. { "contactId": "123" }.',
      },
    });
  }

  try {
    // 1) Fetch contact from HubSpot
    const contactResp = await axios.get(
      `${HUBSPOT_API_BASE}/crm/v3/objects/contacts/${contactId}`,
      {
        headers: {
          Authorization: `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json',
        },
        params: {
          properties: 'firstname,lastname,email,phone,jobtitle,company',
        },
      }
    );

    const contact = contactResp.data; // { id, properties: {...} }

    // 2) Fetch deals associated with this contact (same logic as /api/contacts/:id/deals)
    const associationsResp = await axios.get(
      `${HUBSPOT_API_BASE}/crm/v3/objects/contacts/${contactId}/associations/deals`,
      {
        headers: {
          Authorization: `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json',
        },
      }
    );

    let deals = [];
    if (associationsResp.data.results && associationsResp.data.results.length > 0) {
      const dealIds = associationsResp.data.results.map((r) => r.id);

      const dealsResp = await axios.post(
        `${HUBSPOT_API_BASE}/crm/v3/objects/deals/batch/read`,
        {
          inputs: dealIds.map((id) => ({ id })),
          properties: ['dealname', 'amount', 'dealstage', 'pipeline'],
        },
        {
          headers: {
            Authorization: `Bearer ${HUBSPOT_TOKEN}`,
            'Content-Type': 'application/json',
          },
        }
      );

      deals = dealsResp.data.results || [];
    }

    // 3) Build prompt for OpenAI
    const contactProps = contact.properties || {};
    const safe = (v) => (v == null || v === '' ? 'Unknown' : v);

    const prompt = `
You are an assistant helping a smart thermostat subscription company called Breezy.

Here is the customer profile:

- Name: ${safe(contactProps.firstname)} ${safe(contactProps.lastname)}
- Email: ${safe(contactProps.email)}
- Job Title: ${safe(contactProps.jobtitle)}
- Company: ${safe(contactProps.company)}

Here are their associated deals (each representing a Breezy Premium subscription event):

${
  deals.length > 0
    ? deals
        .map((d) => {
          const p = d.properties || {};
          return (
            '- Deal: ' +
            safe(p.dealname) +
            ', Amount: ' +
            safe(p.amount) +
            ', Stage: ' +
            safe(p.dealstage) +
            ', Pipeline: ' +
            safe(p.pipeline)
          );
        })
        .join('\n')
    : 'No deals found.'
}

Using this information, write a **very concise** summary with: 
1. A one-sentence description of this customer's relationship with Breezy. The deal stage values represnet the following statuses: (appointmentscheduled = Trial started), (qualifiedtobuy = Active trial user), (closedwon - Converted to paid subscription), (closedlost = Trial ended without conversion)
2. Their current subscription/conversion status (e.g., trial, active paid, churned). The deal stage values represnet the following statuses: (appointmentscheduled = Trial started), (qualifiedtobuy = Active trial user), (closedwon - Converted to paid subscription), (closedlost = Trial ended without conversion)
3. The next best action for a sales or marketing user.
4. If they are a famous musician provide their top selling or most popular song and year of release. Otherwise provide an some useful about the person.

Respond in 4 short bullet points.
`.trim();

    // 4) Call OpenAI using axios
    const aiRes = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: 'gpt-4o-mini', // or any chat model you have
        messages: [
          { role: 'system', content: 'You are a helpful CRM assistant.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.3,
      },
      {
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
      }
    );

    const aiChoice = aiRes.data.choices?.[0];
    const aiText =
      aiChoice?.message?.content?.trim() || 'No summary generated.';

    res.json({
      summary: aiText,
      contactId,
    });
  } catch (err) {
    console.error(
      'AI summary error:',
      err.response?.data || err.message || err
    );
    res.status(500).json({
      error: 'Failed to generate contact summary',
      details: err.response?.data || { message: err.message },
    });
  }
});


// Serve static files from public directory (for easy frontend development)
app.use(express.static(path.join(__dirname, 'public')));



// Validate token on startup
if (!HUBSPOT_TOKEN) {
  console.error('❌ ERROR: HUBSPOT_ACCESS_TOKEN not found in .env file');
  console.error('Please create a .env file and add your HubSpot Private App token');
  process.exit(1);
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'Server is running', 
    timestamp: new Date().toISOString() 
  });
});

// GET endpoint - Fetch contacts from HubSpot
app.get('/api/contacts', async (req, res) => {
  try {
    const response = await axios.get(
      `${HUBSPOT_API_BASE}/crm/v3/objects/contacts`,
      {
        headers: {
          'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json'
        },
        params: {
          limit: 50,
          properties: 'firstname,lastname,email,phone,address'
        }
      }
    );
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching contacts:', error.response?.data || error.message);
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch contacts',
      details: error.response?.data || error.message
    });
  }
});

// POST endpoint - Create new contact in HubSpot
app.post('/api/contacts', async (req, res) => {
  try {
    const response = await axios.post(
      `${HUBSPOT_API_BASE}/crm/v3/objects/contacts`,
      {
        properties: req.body.properties
      },
      {
        headers: {
          'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );
    res.json(response.data);
  } catch (error) {
    console.error('Error creating contact:', error.response?.data || error.message);
    res.status(error.response?.status || 500).json({
      error: 'Failed to create contact',
      details: error.response?.data || error.message
    });
  }
});

// GET endpoint - Fetch all deals from HubSpot
app.get('/api/deals', async (req, res) => {
  try {
    const response = await axios.get(
      `${HUBSPOT_API_BASE}/crm/v3/objects/deals`,
      {
        headers: {
          'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json'
        },
        params: {
          limit: 50,
          properties: 'dealname,amount,dealstage,closedate,pipeline'
        }
      }
    );
    res.json(response.data);
  } catch (error) {
    console.error('Error fetching deals:', error.response?.data || error.message);
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch deals',
      details: error.response?.data || error.message
    });
  }
});

// POST endpoint - Create new deal and associate to contact
app.post('/api/deals', async (req, res) => {
  try {
    const { dealProperties, contactId } = req.body;
    
    // Create the deal with association to contact
    const dealResponse = await axios.post(
      `${HUBSPOT_API_BASE}/crm/v3/objects/deals`,
      {
        properties: dealProperties,
        associations: contactId ? [{
          to: { id: contactId },
          types: [{
            associationCategory: "HUBSPOT_DEFINED",
            associationTypeId: 3 // Deal to Contact association
          }]
        }] : []
      },
      {
        headers: {
          'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );
    
    res.json(dealResponse.data);
  } catch (error) {
    console.error('Error creating deal:', error.response?.data || error.message);
    res.status(error.response?.status || 500).json({
      error: 'Failed to create deal',
      details: error.response?.data || error.message
    });
  }
});

// GET endpoint - Fetch deals associated with a specific contact
app.get('/api/contacts/:contactId/deals', async (req, res) => {
  try {
    const { contactId } = req.params;
    
    // First, get the deal associations for this contact
    const associationsResponse = await axios.get(
      `${HUBSPOT_API_BASE}/crm/v3/objects/contacts/${contactId}/associations/deals`,
      {
        headers: {
          'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );
    
    // If there are associated deals, fetch their full details
    if (associationsResponse.data.results && associationsResponse.data.results.length > 0) {
      const dealIds = associationsResponse.data.results.map(r => r.id);
      
      const dealsResponse = await axios.post(
        `${HUBSPOT_API_BASE}/crm/v3/objects/deals/batch/read`,
        {
          inputs: dealIds.map(id => ({ id })),
          properties: ['dealname', 'amount', 'dealstage', 'closedate', 'pipeline']
        },
        {
          headers: {
            'Authorization': `Bearer ${HUBSPOT_TOKEN}`,
            'Content-Type': 'application/json'
          }
        }
      );
      
      res.json(dealsResponse.data);
    } else {
      res.json({ results: [] });
    }
  } catch (error) {
    console.error('Error fetching deals for contact:', error.response?.data || error.message);
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch deals for contact',
      details: error.response?.data || error.message
    });
  }
});

// Start server
const server = app.listen(PORT, () => {
  console.log('\n✅ Server running successfully!');
  console.log(`🌐 API available at: http://localhost:${PORT}`);
  console.log(`📋 Health check: http://localhost:${PORT}/health`);
  console.log(`📁 Static files served from: /public`);
  console.log('\n💡 Using hot-reload? Run: npm run dev');
  console.log('🛑 To stop server: Press Ctrl+C\n');
});

// Graceful shutdown handling
const gracefulShutdown = (signal) => {
  console.log(`\n⚠️  Received ${signal}, closing server gracefully...`);
  
  server.close(() => {
    console.log('✅ Server closed successfully');
    console.log('👋 Goodbye!\n');
    process.exit(0);
  });

  // Force close after 10 seconds if graceful shutdown fails
  setTimeout(() => {
    console.error('❌ Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
};

// Handle termination signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught errors
process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error);
  gracefulShutdown('UNCAUGHT_EXCEPTION');
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  gracefulShutdown('UNHANDLED_REJECTION');
});
