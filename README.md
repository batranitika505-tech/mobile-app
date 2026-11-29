# JalRakshak 💧

**Learn. Play. Conserve.**

JalRakshak is an educational mobile application designed to make groundwater conservation easier to understand through interactive scenarios, gamified learning, and progress tracking.

The application puts users in realistic water-management situations where they make decisions about groundwater extraction, rainfall harvesting, water contamination, and sustainable agriculture.

Rather than simply presenting information, JalRakshak encourages users to understand the consequences of their decisions through scenario-based learning.

---

## ✨ Key Features

### 🎮 Interactive Learning Modules
Explore four groundwater conservation modules containing 16 educational scenarios:

| Module | Focus |
|---|---|
| **Drought Crisis** | Groundwater depletion, over-extraction, and micro-irrigation |
| **Rainfall Opportunity** | Rainwater harvesting, recharge pits, and check dams |
| **Contamination Crisis** | Groundwater pollution, chemical runoff, and water testing |
| **Smart Agriculture** | Crop diversification and precision irrigation |

### 👤 Authentication and Guest Mode
- Supabase authentication for registered users.
- Guest mode for users who want to explore without signing in.
- Persistent local progress for guest sessions.
- Session restoration and logout handling.

### ☁️ Cloud Progress Synchronization
- Synchronizes authenticated users' progress with Supabase.
- Maintains separate local progress for guest sessions.
- Displays synchronization status.
- Handles network and cloud synchronization failures without incorrectly reporting success.

### 🏆 Server-Verified Leaderboard
- Competitive rankings based on server-verified scores.
- Scenario answers are validated through Supabase backend logic.
- XP is awarded according to verified answer outcomes.
- Prevents the client application from directly deciding competitive scores.

### 🎖️ Achievements
- Ten achievement definitions.
- Dynamic achievement unlocking based on learning progress.
- Eco Coin rewards for qualifying achievements.
- Achievement progress displayed on the profile screen.

### 📜 Educational Achievement Certificate
- Certificate eligibility requires completion of all four modules and at least 3,920 verified XP out of 5,600.
- Authenticated eligibility is calculated using server-verified scores.
- Guest eligibility is calculated using local progress and clearly identified as local.
- Includes a shareable certificate summary.

---

## 🛠️ Technology Stack

| Area | Technology |
|---|---|
| Mobile framework | React Native |
| Development platform | Expo |
| Language | TypeScript |
| Navigation | Expo Router |
| Backend | Supabase |
| Database | PostgreSQL |
| Authentication | Supabase Auth |
| Local persistence | AsyncStorage |
| Certificate rendering | React Native SVG |
| Icons | Lucide React Native |
| Testing | Jest |
| Android builds | Expo Application Services (EAS) |

---

## 🏗️ Application Architecture

JalRakshak separates the user interface, application state, business logic, and backend services.

```
+-------------------------------------------------------+
|                      JALRAKSHAK                       |
+-------------------------------------------------------+
|                 Mobile UI & Navigation                |
|           React Native / Expo / Expo Router           |
+-------------------------------------------------------+
                           |
                           v
+-------------------------------------------------------+
|                     Context Layer                     |
|           Auth Context  |  Progress Context           |
+-------------------------------------------------------+
                           |
                           v
+-------------------------------------------------------+
|                     Service Layer                     |
|    Progress Storage  |  Scoring  |  Certificate       |
+-------------------------------------------------------+
                           |
                           v
+-------------------------------------------------------+
|                   Supabase Backend                    |
|   Auth  |  PostgreSQL  |  RPC Functions / Verified    |
|         |              |  Scores & Leaderboard        |
+-------------------------------------------------------+
```

### Progress Data Flow

#### Guest users
- Progress is stored locally.
- Existing guest progress is restored when the application is reopened.
- Guest progress remains separate from authenticated competitive scores.

#### Authenticated users
- Authentication is handled by Supabase.
- Progress can synchronize with the cloud.
- Competitive XP is validated through backend scoring logic.
- Leaderboard data comes from verified scores.

---

## 📁 Project Structure

```text
JalRakshak/
├── app/
│   ├── (tabs)/
│   │   ├── index.tsx
│   │   ├── game.tsx
│   │   ├── leaderboard.tsx
│   │   └── profile.tsx
│   ├── game/
│   └── onboarding/
├── src/
│   ├── components/
│   │   └── certificate/
│   ├── context/
│   ├── data/
│   ├── lib/
│   ├── services/
│   │   └── __tests__/
│   └── types/
├── supabase/
│   ├── migrations/
│   └── tests/
├── assets/
├── app.json
├── eas.json
├── package.json
└── README.md
```

*The structure above highlights the main application areas; individual files may evolve as development continues.*

---

## 🚀 Getting Started

### Prerequisites
Install the following before running the project:
- Node.js (compatible with project dependencies)
- npm
- Git
- Expo Go or an Android development device
- A Supabase project for authenticated cloud features

### 1. Clone the repository
```bash
git clone https://github.com/batranitika505-tech/mobile-app.git
cd mobile-app
```

### 2. Install dependencies
```bash
npm install
```

### 3. Configure environment variables
Create a `.env` file in the project root:
```env
EXPO_PUBLIC_SUPABASE_URL=your_supabase_project_url
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Use the publishable key from your Supabase project.

> [!IMPORTANT]
> Never put a Supabase service-role key or other privileged secrets in client-side environment variables.

### 4. Configure the database
Apply the SQL migrations available in:
```text
supabase/migrations/
```

These migrations establish the application's authentication, progress, permissions, and leaderboard database functionality. Use your own Supabase project and verify that the required database policies and functions have been applied.

### 5. Start the application
```bash
npx expo start
```

Open the application using Expo Go or an appropriate development build.

---

## 🧪 Running Tests

Run the automated test suite:
```bash
npm test -- --runInBand
```

Run TypeScript validation:
```bash
npx tsc --noEmit
```

Check Git whitespace and patch formatting:
```bash
git diff --check
```

The test suite includes coverage for important application services, including scoring, certificate eligibility, progress storage, and cloud synchronization.

---

## 📱 Android Production Build

JalRakshak uses Expo Application Services (EAS) for Android builds.

1. Install the EAS CLI if required:
   ```bash
   npm install -g eas-cli
   ```
2. Log in:
   ```bash
   eas login
   ```
3. Create a production Android build:
   ```bash
   eas build --platform android --profile production
   ```

Build configuration is maintained in `eas.json`. Configure the required Supabase environment variables in your EAS project before creating a production build.

---

## 🔐 Security and Data Integrity

- JalRakshak uses separate approaches for local learning progress and competitive scoring.
- Authenticated data access is governed by Supabase authentication and database permissions.
- Row Level Security (RLS) is used to protect applicable user data.
- Competitive scenario scoring is validated on the backend.
- The client does not determine authoritative leaderboard XP.
- Certificate eligibility for authenticated users is based on verified scores rather than unverified local XP.
- Guest progress is kept separate from authenticated competitive rankings.

---

## 🎯 Project Objectives

JalRakshak aims to:
- Improve awareness of groundwater conservation.
- Teach sustainable water-management practices through interactive scenarios.
- Encourage informed decision-making through gamification.
- Make groundwater education accessible through a mobile application.
- Demonstrate practical implementation of authentication, cloud synchronization, backend validation, and persistent application state.

---

## 🔮 Future Improvements

Potential areas for future development include:
- Regional and state-level leaderboard rankings.
- More groundwater conservation scenarios.
- Additional educational content and learning resources.
- Expanded analytics for learning progress.
- Further accessibility and localization improvements.

---

## 👩‍💻 Development

- **Project**: JalRakshak
- **Platform**: Android / React Native
- **Repository**: [GitHub – JalRakshak](https://github.com/batranitika505-tech/mobile-app)

Built to encourage responsible groundwater use through technology and interactive education.

**Learn. Play. Conserve. 💧**
