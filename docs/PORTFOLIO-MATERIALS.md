# FeatureFlow portfolio materials

**Private draft for the owner's review.** Verify the final implementation, actual browser screenshots, scope of personal contributions, exact GitHub and live URLs, and QA results before use. Leave unknown links and metrics out of public copy. Keep LinkedIn unpublished until separately approved.

## Case-study draft

**FeatureFlow · Control features. Release with confidence.**  
Personal developer tool by Krishna Pathak, Full-Stack Developer. Developed with AI assistance.

A deploy should not be the only way to turn a feature on or off. FeatureFlow explores a narrower problem: change a feature's behavior for one environment, expose it gradually to users, and let an integrating application get a predictable answer with a safe fallback.

The dashboard separates projects and environments, while the evaluation path uses scoped keys. The React/TypeScript UI, Node evaluation API and Supabase PostgreSQL model make the control and runtime paths visible. A small TypeScript SDK illustrates how an integrating server asks for typed results; a synthetic public playground illustrates targeting without sharing real project data. The visual design makes environment scope and rule order visible at the point a change is made.

**Show only what has been reproduced:** real dashboard/flag configuration, the public playground and actual response JSON, test methods and results, and any measured performance with the browser, viewport, device/network mode and measurement date. Link to the verified build and repository if available. Separate mock fixtures from hosted database or browser validation. No user counts, security guarantee, fabricated benchmark or customer adoption claim. Document free-tier and email limits and what is out of MVP scope.

## Résumé candidate

**FeatureFlow — Full-Stack Feature Management Tool**  
Personal AI-assisted project · React, TypeScript, Node.js, Supabase PostgreSQL

Use only the bullets supported by final verification:

- Developed a feature-management dashboard for defining typed flags and configuring their behavior independently across project environments.
- Implemented deterministic percentage rollouts and priority-based targeting, with evaluation results exposed through a validated REST API.
- Built a TypeScript SDK supporting typed values, timeouts, batch evaluation and caller-supplied fallbacks.
- Designed environment-scoped evaluation keys and PostgreSQL access controls; documented key lifecycle and relevant release checks.

Public professional link: [Krishna Pathak's portfolio](https://krishna-pathak-portfolio.netlify.app/). Add repository/live links only once they are confirmed.

## LinkedIn announcement draft — do not publish

I built FeatureFlow to solve a release problem I wanted to understand better: how do you change what users see without deploying the whole app again?

It lets you configure a flag separately for development and production, target a group of users, and try a staged rollout. I built the dashboard in React and TypeScript, backed it with Supabase and a Node.js evaluation API, and added a TypeScript SDK so an app can ask for an answer with a safe fallback.

The part I learned the most from was separating management access from evaluation. An app should be able to read the answer for its environment without being able to edit the flag. I used AI assistance during development and validation.

[Add verified demo and repo links before approval. Delete this note before posting.]
