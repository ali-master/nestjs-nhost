# Platform and PostgreSQL

Nhost manages the infrastructure. Auth issues tokens, Hasura translates operations into database reads and writes, Storage keeps object bytes plus metadata, and Functions provides HTTP handlers. Run hosts long-lived containers. For AI features use the enabled platform API or the application's provider from a backend service. The installed JavaScript SDK has no dedicated Run, AI provisioning or database migration client. Store secrets outside the repository. Use independent credentials for databases, webhook verification, JWT signing and administrative GraphQL.

## Direct database clients

Use a dedicated least-privileged connection and enforce ownership inside each transaction. Direct SQL does not apply Hasura permissions. Pin the verified subject to the query. Use TLS and a deployment-appropriate pool size. Inject ORM repositories through the app’s own persistence module. These structural examples show the operations each adapter needs. Substitute your generated schema and database types.

```ts
import type { Identity } from '@usex/nestjs-nhost'
type Row = { id: string; title: string }
type Filter = { ownerId: string }
export function prisma(db: { document: { findMany(q: { where: Filter }): Promise<Row[]> } }, u: Identity) {
  return db.document.findMany({ where: { ownerId: u.id } })
}
export function typeorm(repository: { findBy(filter: Filter): Promise<Row[]> }, u: Identity) {
  return repository.findBy({ ownerId: u.id })
}
export function mikro(repository: { find(filter: Filter): Promise<Row[]> }, u: Identity) {
  return repository.find({ ownerId: u.id })
}
export function drizzle<C, P>(query: { where(predicate: P): PromiseLike<Row[]> },
  column: C, eq: (col: C, id: string) => P, u: Identity) {
  return query.where(eq(column, u.id))
}
export function postgres(pool: { query(sql: string, values: string[]): Promise<{ rows: Row[] }> }, u: Identity) {
  return pool.query('select id, title from documents where owner_id = $1', [u.id])
}
```

For Drizzle pass the select builder after from(documents), documents.ownerId and eq. For MikroORM fork the entity manager per request. With Prisma or TypeORM map ownerId to owner_id explicitly. With pg release acquired clients in finally. Keep pool ownership at application level.

