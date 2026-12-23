# Agent Instructions & Guidelines

This document contains persistent operational guidelines for AI agents working in this repository.

---

## 1. Build, Execution & Deployment Workflows

**Core Rule:** AI agents MUST strictly use the predefined `make` targets from the [`Makefile`](Makefile) for all tasks (building, checking, running, deploying) instead of invoking ad-hoc `npm` or `docker` commands directly.

### Standard Make Targets:
* **`make dev`**: Start the local Vite development server.
* **`make build`**: Run TypeScript type-checking and the Vite production build (`tsc && vite build`). Always execute this before completing a task or submitting code.
* **`make preview`**: Preview the compiled production build locally.
* **`make docker-build`**: Build the local Docker image (`faltality:latest`).
* **`make docker-run`**: Run the containerized app locally on port 8080.
* **`make deploy`**: Build multi-arch image, push to registry, and trigger Scaleway container redeployment (reads credentials securely from `.env`).

---

## 2. Secrets & Environment Configuration

* **Zero-Leak Policy:** Never commit secrets, container IDs, internal infrastructure URLs, or private project identifiers into git history or public files.
* Environment variables belong exclusively in `.env` (which is ignored by [`.gitignore`](.gitignore)).
* Public templates or dummy variables belong in [`.env.example`](.env.example).

---

## 3. Technology Stack & Design Conventions

* **Engine:** Three.js (r186+) with TypeScript and Vite.
* **Art Style:** Soft Stylized PBR (warm, matte clay-diorama look, Tidepost direction): `MeshStandardMaterial` lit by the sky-baked IBL (`SkyEnvironment`) plus a shared rim/fresnel light. No full-screen ink outlines.
  * Use `createStylizedMaterial()` from [`src/materials.ts`](src/materials.ts) for procedural meshes (matte by default, `roughness` 0.82, `metalness` 0).
  * Use `modelLoader.load()` from [`src/assetLoader.ts`](src/assetLoader.ts) for GLTF/GLB models: it keeps the GLB's own PBR materials and adds shadows + rim light.
