# Bitespeed Identity Reconciliation

A REST API service that links customer identities across multiple purchases using different contact information.

## Live Endpoint

> After deploying, update this with your hosted URL:
> `POST https://your-app.onrender.com/identify`

## Setup

```bash
npm install
npm run dev      # development with ts-node
npm run build    # compile TypeScript
npm start        # run compiled JS
```

## API

### POST /identify

**Request:**
```json
{
  "email": "mcfly@hillvalley.edu",
  "phoneNumber": "123456"
}
```

**Response:**
```json
{
  "contact": {
    "primaryContatctId": 1,
    "emails": ["lorraine@hillvalley.edu", "mcfly@hillvalley.edu"],
    "phoneNumbers": ["123456"],
    "secondaryContactIds": [23]
  }
}
```

## Logic

1. If no contacts match the incoming email/phone → create new **primary** contact.
2. If contacts match and there's new info → create a new **secondary** contact linked to the primary.
3. If two separate **primary** contacts are linked by the request → the older one stays primary, the newer is demoted to **secondary**.

## Deploy to Render

1. Push to GitHub
2. Create a new **Web Service** on [render.com](https://render.com)
3. Set **Build Command**: `npm install && npm run build`
4. Set **Start Command**: `npm start`
5. No environment variables required (SQLite is file-based)

> **Note:** Render's free tier has ephemeral storage. For persistent data across restarts, use a PostgreSQL add-on or migrate to `pg` driver.
