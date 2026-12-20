# PrakanGuard

A web application for reporting and monitoring road flooding in six districts of Samut Prakan Province, Thailand.

Live site: [prakanguard-web.vercel.app](https://prakanguard-web.vercel.app)

## Overview

Samut Prakan is a low-lying area along the Chao Phraya River and the Gulf of Thailand. Heavy rainfall and high tides regularly cause flooding on main roads and local streets. PrakanGuard gives residents and drivers current flood levels, route conditions and short-term rain forecasts.

## Features

- Map of monitored flood points in six districts: Mueang Samut Prakan, Bang Phli, Phra Pradaeng, Bang Bo, Phra Samut Chedi and Bang Sao Thong. Road, satellite and terrain layers are available.
- Three warning levels:
  - Watch (5 to 20 cm): standing water on the road surface. Vehicles may pass with caution.
  - High risk (21 to 50 cm): water at half wheel height. Small passenger cars should avoid the route.
  - No passage (above 50 cm): all vehicles must avoid the route.
- Rain detection and 24-hour hourly forecast, refreshed every 5 minutes.
- Citizen reports with flood depth, photograph and GPS location.
- Assistant that suggests routes around flooded points and lists emergency contacts.
- Responsive layout with a dark mode.

## Stack

- Frontend: React 18, Vite, Tailwind CSS
- Map: Leaflet with OpenStreetMap, CartoDB and Esri imagery
- Icons: Lucide React
- Hosting and data: Vercel, Supabase

## Getting Started

```bash
npm install
npm run dev
npm run build
```

The development server runs at `http://localhost:5173`. Copy `.env.example` to `.env` and set the required variables before use.

The administration portal is documented in [admin/README.md](admin/README.md). Further documentation is in the `docs/` directory.
