# Conventions & Coding Standards

---

## Backend (Java / Spring Boot)

### Package Structure
```
com.ss.isharaback
├── config/          — Spring configuration classes (@Configuration)
├── controller/      — REST and WebSocket controllers
├── dto/             — Data Transfer Objects, grouped by domain
├── exception/       — Custom exceptions + global handler
├── mapper/          — Entity ↔ DTO conversion
├── model/           — JPA entities + enums
├── repository/      — Spring Data JPA repositories
├── security/        — JWT provider, filters, user details service
├── service/         — Business logic
└── util/            — Utility classes (e.g., SecurityUtils)
```

### Coding Rules

| Rule | Convention |
|------|-----------|
| **Dependency Injection** | Constructor injection via `@RequiredArgsConstructor` (Lombok). Never field injection. |
| **Lombok** | Use `@Getter @Setter @Builder @NoArgsConstructor @AllArgsConstructor` on entities/DTOs. Use `@Data` on DTOs only (not entities). |
| **Entity equality** | ID-based `equals()`, `getClass().hashCode()`. Never include collections. |
| **Fetch strategy** | Always `FetchType.LAZY`. Use explicit joins or `@EntityGraph` when needed. |
| **Transactions** | `@Transactional` on service methods, not controllers. Use `readOnly = true` for queries. |
| **Validation** | Jakarta Validation annotations on DTOs (`@NotBlank`, `@Size`, `@Email`). Validated with `@Valid` in controllers. |
| **Passwords** | Write-only via `@JsonProperty(access = Access.WRITE_ONLY)`. Stored as BCrypt hash. |
| **Timestamps** | Use `OffsetDateTime`. Auto-populated with `@CreationTimestamp` / `@UpdateTimestamp`. |
| **Logging** | Lombok `@Slf4j`. Log at `INFO` for business events, `DEBUG` for technical details, `WARN/ERROR` for failures. |

### API Response Format
Every REST response uses the `ApiResponse<T>` envelope:
```json
{
  "success": true,
  "message": "Operation successful",
  "data": { /* payload */ },
  "timestamp": "2026-05-31T07:00:00Z"
}
```

Error responses follow the `ErrorResponse` format:
```json
{
  "timestamp": "2026-05-31T07:00:00Z",
  "status": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "path": "/api/auth/register",
  "validationErrors": [
    { "field": "email", "message": "Email should be valid" }
  ]
}
```

### Exception Handling
- Custom exceptions in `exception/` package: `ResourceNotFoundException`, `DuplicateResourceException`, `InvalidCredentialsException`, `InvalidFileException`, `AccessDeniedException`, `UnauthorizedException`
- All handled by `GlobalExceptionHandler` which maps to appropriate HTTP status codes
- Never throw raw Spring exceptions from service layer

---

## Frontend (TypeScript / React)

### Project Structure
```
src/
├── components/      — Shared/reusable components
├── contexts/        — React context providers
├── hooks/           — Custom React hooks
├── layouts/         — Layout wrappers (AuthLayout, MeetingLayout)
├── pages/           — Page components (each in its own folder)
│   └── {page}/
│       ├── {Page}.tsx
│       └── components/    — Page-specific components
├── services/        — API service modules
├── styles/          — Global/shared styles
└── types/           — TypeScript type definitions
```

### Coding Rules

| Rule | Convention |
|------|-----------|
| **Components** | Functional components only. Named exports for sub-components, default export for page root. |
| **State management** | React Context for global state. No Redux/Zustand. |
| **Type definitions** | Use `interface` for object shapes, `type` for unions/aliases. Mirror backend DTOs. |
| **API calls** | Always go through `services/*.service.ts`. Use `apiClient` from `api.ts`. |
| **Form handling** | `react-hook-form` with `zod` schema validation via `@hookform/resolvers`. |
| **Icons** | Lucide React (`lucide-react`). No other icon libraries. |
| **CSS** | Tailwind CSS v4 (Vite plugin). Utility classes in JSX. |
| **Routing** | React Router v7 (`react-router-dom`). All routes defined in `App.tsx`. |
| **Lazy loading** | Use `React.lazy()` + `Suspense` for protected pages behind auth. |
| **Error handling** | Services throw on API errors. Callers handle with try/catch. `apiClient` auto-handles 401 (redirect to login). |

### Import Order
```typescript
// 1. React / framework imports
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

// 2. Third-party libraries
import { useForm } from 'react-hook-form';

// 3. Internal services/hooks/contexts
import { authService } from '../services/auth.service';
import { useLanguages } from '../contexts/LanguageContext';

// 4. Internal components
import FormInput from '../components/FormInput';

// 5. Types
import type { LoginRequest } from '../types/auth.types';

// 6. Styles/assets
import './Login.css';
```

---

## Git Conventions

| Convention | Format |
|-----------|--------|
| **Branch naming** | `feature/{short-description}`, `fix/{short-description}`, `refactor/{short-description}` |
| **Commit messages** | Imperative mood: `Add meeting chat feature`, `Fix JWT refresh token logic` |
| **Never commit** | `.env`, `node_modules/`, `target/`, IDE-specific files (already in `.gitignore`) |

---

## API URL Patterns

| Pattern | Example | Usage |
|---------|---------|-------|
| Collection | `GET /api/meetings` | List resources |
| Single item | `GET /api/meetings/{code}` | Get by identifier |
| Nested collection | `GET /api/meetings/{code}/participants` | Sub-resources |
| Action | `POST /api/meetings/{code}/start` | State transitions |
| Search | `GET /api/users/search?keyword=...` | Query operations |
| Pagination | `GET /api/translations/history?page=0&size=10&sortBy=createdAt&sortDir=desc` | Paginated lists |
