# Athlete Intelligence & Decision Engine

A long-term software, data, and analytics project for soccer player evaluation, scouting, recruitment, and decision support.

The working title is **Athlete Intelligence & Decision Engine**. “Athlete” names the broader analytical idea. The domain stays soccer, so the system can go deep instead of spreading thinly across every sport. A final product name can wait until branding and deployment matter.

This repository currently holds the project direction. Application code has not started. The authoritative plan is [Athlete Intelligence and Decision Engine.pdf](Athlete%20Intelligence%20and%20Decision%20Engine.pdf).

## Purpose

Professional soccer produces large amounts of player information: appearances, minutes, goals, assists, shooting, passing, possession, defensive actions, physical data, age, position, team, competition, and season history. Having that information does not answer a recruitment decision.

A club replacing a winger may face hundreds of players, a limited budget, an age range, tactical requirements, questions about whether performance translates between competitions, and a preference for development potential. A single leaderboard cannot resolve that.

The engine exists to close the gap between player data and useful decisions. The direction is **data → evidence → decision**. Raw soccer data goes in. Structured profiles, comparisons, rankings, recommendations, estimated value, fit assessments, and other decision-relevant outputs come out.

## What the system is for

The mature product is a lightweight internal recruitment and player-intelligence platform: a decision-support tool a soccer organization could plausibly use. It organizes evidence, identifies candidates, quantifies selected characteristics, reveals tradeoffs, and helps a person investigate a decision more systematically.

It supports human judgment. It does not replace scouts, and it does not treat a model score as proof that a player should be signed. A strong result says why a player surfaced, which information contributed, and where the limits are.

The work underneath the interface is the product. A conventional statistics site sorts players by goals, assists, pass completion, or progressive carries. This engine combines information and reasons over it: filter a population, normalize metrics, apply an interpretable weighting scheme, account for sample size, surface tradeoffs, compare profiles, rank candidates, and explain the result.

### Questions it should eventually answer

Features earn a place only when they serve a coherent decision.

- **Discovery.** Find players who meet concrete requirements, such as under-23 right wingers with enough minutes and strong progression and chance creation.
- **Similarity.** Given a player a club cannot acquire, find others with a similar statistical profile.
- **Role fit.** Distinguish profiles inside a position and match players to a set of responsibilities.
- **Value.** Compare estimated contribution with a representation of cost, and flag players who look unusually strong relative to that cost, with uncertainty visible.
- **Constrained recruitment.** Search combinations of signings under budget, age, position, and tactical limits.
- **Projection.** Where the data and a real test exist, investigate future development or future performance.

### Users

The primary conceptual user is a soccer recruitment or analytics professional: a recruitment analyst building a shortlist, a scout choosing whom to watch, a sporting director comparing options under a budget, or a coach or analyst comparing styles. A public site could later serve technically interested fans, journalists, students, and researchers.

Early versions do not need multiple user types. Roles and permissions appear only if a real workflow requires them.

## Long-term capabilities

These arrive gradually. The final platform does not need every soccer-analysis idea.

| Area | Direction |
| --- | --- |
| Player representation | A multidimensional profile, not one overall number. Attacking, midfield, and defensive dimensions differ, and roles inside the same position can differ. Exact stats and roles follow the data and the soccer reasoning. |
| Normalization and context | Rates, percentiles, standardization, position-specific comparison, minimum minutes, reliability, and competition context — each one only when it solves a specific comparison problem, with the method and its distortions explainable. |
| Ranking | Early weighted scores, later role-specific and interpretable. Weights represent priorities. If a recruitment score exists, a user can inspect what contributed to it. |
| Similarity | Rank other players by statistical profile. Decide features, scaling, position constraints, the similarity measure, missing values, and how little playing time affects confidence. Start with direct comparison. Euclidean distance, cosine similarity, or faster nearest-neighbor search only when they are appropriate and the data size requires them. |
| Recruitment search | Hard constraints plus softer preferences, with explanations and tradeoffs. |
| Valuation | Optional, and only with reliable information. Compare performance, age, role, development, comparables, and market information. Evaluate against history and expose uncertainty. The goal is relative strength versus cost, not an “objective” transfer price. |
| Prediction | Optional. A simple statistical baseline comes first. A model is added only for a genuine predictive question, with a clear target, separated evaluation data, a metric, leakage checks, a baseline comparison, and an account of the errors. |
| Validation | Historical tests for recommendations and predictions, using only information that would have been known at the time. |
| Squad optimization | Choose several players under a shared budget and positional needs. Begin with exhaustive search on a tiny candidate set, then more efficient methods when the problem and the algorithms justify them. |

## How the project evolves

The same project grows. It is not rebuilt from scratch at each stage. Architecture stays as simple as the current problem allows.

1. **Beginner program.** A small command-line Python program. A few players entered by hand, a handful of statistics, a simple score, a comparison, and printed output. Only language features that are already understood.
2. **Structured analysis.** Collections of players, calculated metrics, filters, rankings, and data read from files. Functions, then modules, as those tools are learned.
3. **A more dependable program.** Validation, error handling, clearer abstractions, type hints, configuration, documentation, and tests.
4. **Data processing.** Ingest public datasets, clean and standardize them, calculate derived metrics, and record where data came from, when it was collected, and what limits apply. Provenance is part of the design. Unavailable statistics are not invented.
5. **Persistent storage.** Files first. A relational database such as PostgreSQL when structured, related data needs keys, constraints, joins, transactions, and indexes.
6. **Deeper analysis.** Richer profiles, similarity, recruitment filtering, ranking explanations, and optimization. Predictive modeling only for a legitimate, testable question.
7. **Backend.** A Python API, likely FastAPI, once the analytical engine is already useful on its own. Routes expose search, profiles, comparisons, similarity, and recommendations. Analysis stays outside the route handlers.
8. **Website.** A deployable interface after the core is worth showing: directories, player pages, comparisons, similarity, recruitment search, shortlists, charts, and explanations. React and Next.js fit later, because they match existing web experience. Visuals should make an analytical question easier to answer.
9. **Professional practice, as complexity requires it.** Testing, debugging, Git history, documentation, deployment, performance measurement, and security basics. Authentication only if users need private shortlists, custom profiles, or saved analyses.

### Data

Early versions need no external source. Hand-entered sample records are enough. Later versions can use static public files such as CSV, then automatically collected or API-sourced data when a source is legal, affordable, reliable, and useful. The system must remain usable with free data. It does not depend on a commercial soccer-data provider.

Once real datasets arrive, processing is explicit: ingestion, validation, cleaning, transformation, feature calculation, and storage. Names, clubs, competitions, identifiers, units, and missing records are handled on purpose, and a pipeline can be rerun safely.

### Engineering practices

- **Algorithms** appear when a feature needs them: dictionaries for lookup, sets for uniqueness, heaps for top-k retrieval, binary search on sorted histories, graphs for relationships such as movement between teams, and search or optimization for constrained recruitment. Techniques are not imported just to demonstrate them.
- **Testing** becomes serious once the foundations are in place. Calculations, transformations, ranking, filters, database operations, and API responses need checks, because a wrong formula can still print a plausible number. A discovered bug gets a test that would have caught it.
- **Errors** are handled deliberately: missing files, failed requests, invalid values, thin samples, and database failures. Recoverable failures stay distinct from bad analytical assumptions.
- **Performance** follows measurement. Profiling picks the bottleneck. Improvements might include a better algorithm, an index, vectorized work, caching, pagination, batching, or background processing, with the cost of each change understood.
- **Deployment** stays local until a public version is useful. Hosting should stay free or genuinely low-cost. Paid tools are considered only when a free option cannot provide the same result.
- **Documentation** grows with the software: how to run it, how the parts interact, where data comes from, model assumptions, schema, API use, tests, and known limits.

## Portfolio context

The project is built progressively from first principles. Ideas from an earlier soccer analytics effort — an ETL pipeline, normalized metrics, role-based scoring, and similarity — can inform the direction. This repository is a new system, developed as the implementation becomes understandable enough to change and defend.

It is meant to complement Hoops Stock Market. That project combines basketball with markets and full-stack product work. This one combines soccer with statistics, algorithms, decision support, data engineering, and software systems.

It belongs on a résumé only after the functionality exists and has been measured. Useful later evidence includes data scale, speed, leagues or seasons covered, validated model error, search latency, meaningful test coverage, and gains from indexing or other measured optimizations.

## Boundaries

These limits are part of the design.

- Technologies are added because they solve a current problem.
- The interface presents analysis. Charts are there to explain a result.
- Machine learning is used when a simpler, evaluated approach is not enough.
- Python fundamentals stay ahead of framework and architecture work.
- Important components stay explainable, including simplified versions that can be rebuilt without assistance.
- Architecture stays small until scale requires more. A monolith can remain appropriate for a long time.
- Claims about players, predictions, and valuations stay within what the data supports.
- Private health, wearable, or other sensitive athlete data is outside the current scope.
- The stack stays approximately zero-cost: Python, Git, SQLite or PostgreSQL, FastAPI, the scientific Python libraries, React, and Next.js are all available without a commercial data contract.

## What success looks like

The project is in good shape when these are true together:

- It addresses a coherent recruitment and player-intelligence problem.
- Outputs go beyond raw statistics, and the central claims have been checked.
- The software is more than a notebook or a one-off script: tested, maintainable, and explainable.
- Another person can explore it through a usable interface.
- Performance fits the actual scale.
- The important parts can be implemented, debugged, modified, and defended in a technical conversation.

## Status

Planning only. The first program — a small Python script over a handful of manually entered players — has not been written yet.
