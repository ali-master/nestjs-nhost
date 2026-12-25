import {
  buildSchema,
  parse,
  validate,
  print,
  Kind,
  separateOperations,
  isListType,
  isNonNullType,
  isEnumType,
  isInputObjectType,
  isObjectType,
  isAbstractType,
  isTypeSubTypeOf,
  typeFromAST,
  findBreakingChanges,
  findDangerousChanges,
  type GraphQLType,
  type GraphQLObjectType,
  type SelectionSetNode,
  type DocumentNode,
} from 'graphql';
import { check } from '../utils/nhost-error.util.js';
/** Compare checked-in SDL with a candidate schema. */
export function schemaDrift(before: string, after: string) {
  const a = buildSchema(before),
    b = buildSchema(after);
  return {
    breaking: findBreakingChanges(a, b),
    dangerous: findDangerousChanges(a, b),
  };
}
/** Upper bound on selected fields. Enforce separate pagination bounds in Hasura. */
export function queryCost(document: DocumentNode, max = 500) {
  const fragments = new Map(
    document.definitions
      .filter((d) => d.kind === Kind.FRAGMENT_DEFINITION)
      .map((f) => [f.name.value, f.selectionSet]),
  );
  let cost = 0;
  function walk(set: SelectionSetNode, depth: number) {
    check(depth <= 64, 'GraphQL depth exceeded');
    for (const field of set.selections) {
      check(++cost <= max, 'GraphQL complexity exceeded');
      if (field.kind === Kind.FRAGMENT_SPREAD) {
        const fragment = fragments.get(field.name.value);
        check(fragment, 'Unknown fragment');
        walk(fragment, depth + 1);
      } else if (field.selectionSet) walk(field.selectionSet, depth + 1);
    }
  }
  for (const def of document.definitions)
    if (def.kind === Kind.OPERATION_DEFINITION) walk(def.selectionSet, 1);
  return cost;
}
/** Emit self-contained SDK-compatible documents for named operations against one role's schema. */
export function generateOperations(sdl: string, source: string) {
  const schema = buildSchema(sdl),
    document = parse(source, { noLocation: true });
  const problems = validate(schema, document);
  if (problems.length)
    throw new Error(problems.map((v) => v.message).join('\n'));
  check(
    document.definitions.some((d) => d.kind === Kind.OPERATION_DEFINITION),
    'Expected operation',
  );
  const inputs = new Map<string, string>();
  const scalars = new Map(
    Object.entries({
      Int: 'number',
      Float: 'number',
      String: 'string',
      ID: 'string',
      Boolean: 'boolean',
    }),
  );
  function ts(t: GraphQLType, set?: SelectionSetNode): string {
    if (isNonNullType(t)) return nonNull(t.ofType, set);
    return nonNull(t, set) + ' | null';
  }
  function nonNull(t: GraphQLType, set?: SelectionSetNode): string {
    if (isListType(t)) return 'Array<' + ts(t.ofType, set) + '>';
    if (isEnumType(t))
      return t
        .getValues()
        .map((v) => JSON.stringify(v.name))
        .join(' | ');
    if (isInputObjectType(t)) {
      const name = 'Input_' + t.name;
      if (!inputs.has(name)) {
        inputs.set(name, '');
        const fields = Object.values(t.getFields()).map(
          (f) =>
            f.name +
            (isNonNullType(f.type) && f.defaultValue === undefined ? '' : '?') +
            ': ' +
            ts(f.type),
        );
        inputs.set(
          name,
          'export type ' + name + ' = { ' + fields.join('; ') + ' }',
        );
      }
      return name;
    }
    if (isObjectType(t)) return result(t, set!);
    if (isAbstractType(t))
      return schema
        .getPossibleTypes(t)
        .map((o) => result(o, set!))
        .join(' | ');
    return scalars.get(String(t)) ?? 'unknown';
  }
  function result(parent: GraphQLObjectType, set: SelectionSetNode): string {
    return set.selections
      .map((s) => {
        const optional = s.directives?.some((d) =>
          ['skip', 'include'].includes(d.name.value),
        );
        if (s.kind === Kind.FIELD) {
          const field = s.name.value;
          const type =
            field === '__typename'
              ? JSON.stringify(parent.name)
              : ts(parent.getFields()[field]!.type, s.selectionSet);
          return (
            '{ ' +
            (s.alias ?? s.name).value +
            (optional ? '?' : '') +
            ': ' +
            type +
            ' }'
          );
        }
        const part =
          s.kind === Kind.INLINE_FRAGMENT
            ? s
            : document.definitions.find(
                (d) =>
                  d.kind === Kind.FRAGMENT_DEFINITION &&
                  d.name.value === s.name.value,
              );
        check(
          part &&
            (part.kind === Kind.FRAGMENT_DEFINITION ||
              part.kind === Kind.INLINE_FRAGMENT),
          'Invalid fragment',
        );
        if (
          part.typeCondition &&
          !isTypeSubTypeOf(
            schema,
            parent,
            typeFromAST(schema, part.typeCondition)!,
          )
        )
          return 'Record<never, never>';
        const value = result(parent, part.selectionSet);
        return optional ? 'Partial<' + value + '>' : value;
      })
      .join(' & ');
  }
  const output = [
    `import type { DocumentNode } from 'graphql'`,
    'type Typed<R,V> = DocumentNode & { __apiType?: (variables:V)=>R }',
  ];
  for (const [name, doc] of Object.entries(separateOperations(document))) {
    check(name, 'Name every operation');
    queryCost(doc);
    const op = doc.definitions.find(
      (d) => d.kind === Kind.OPERATION_DEFINITION,
    )!;
    const vars = op.variableDefinitions?.map(
      (v) =>
        v.variable.name.value +
        (v.type.kind === Kind.NON_NULL_TYPE && !v.defaultValue ? '' : '?') +
        ': ' +
        ts(typeFromAST(schema, v.type)!),
    );
    output.push(
      'export type ' + name + 'Variables = { ' + (vars ?? []).join('; ') + ' }',
      'export type ' +
        name +
        'Result = ' +
        result(schema.getRootType(op.operation)!, op.selectionSet),
      'export const ' +
        name +
        'Document: Typed<' +
        name +
        'Result,' +
        name +
        'Variables> = ' +
        JSON.stringify(parse(print(doc), { noLocation: true })) +
        ' as unknown as DocumentNode',
    );
  }
  return [...output, ...inputs.values()].join('\n') + '\n';
}

/** Generate a typed Nest action boundary. The application supplies runtime parsing and business logic. */
export function generateAction(sdl: string, name: string) {
  const schema = buildSchema(sdl);
  const action =
    schema.getMutationType()?.getFields()[name] ??
    schema.getQueryType()?.getFields()[name];
  check(
    action && typeof action.name === 'string' && action.name === name,
    'Unknown Hasura action',
  );
  const declarations = new Map<string, string>();
  function type(t: GraphQLType, nullable = true): string {
    if (isNonNullType(t)) return type(t.ofType, false);
    const suffix = nullable ? ' | null' : '';
    if (isListType(t)) return 'Array<' + type(t.ofType) + '>' + suffix;
    if (isEnumType(t))
      return (
        t
          .getValues()
          .map((v) => JSON.stringify(v.name))
          .join(' | ') + suffix
      );
    if (isInputObjectType(t) || isObjectType(t)) {
      const id = 'Action_' + t.name;
      if (!declarations.has(id)) {
        declarations.set(id, '');
        const fields = Object.values(t.getFields()).map(
          (f) =>
            f.name +
            (isInputObjectType(t) && !isNonNullType(f.type) ? '?' : '') +
            ': ' +
            type(f.type),
        );
        declarations.set(
          id,
          'export type ' + id + ' = { ' + fields.join('; ') + ' }',
        );
      }
      return id + suffix;
    }
    return (
      (new Map(
        Object.entries({
          String: 'string',
          ID: 'string',
          Float: 'number',
          Int: 'number',
          Boolean: 'boolean',
        }),
      ).get(String(t)) ?? 'unknown') + suffix
    );
  }
  const inputs = action.args.map(
    (a) =>
      a.name +
      (!isNonNullType(a.type) || a.defaultValue ? '?' : '') +
      ': ' +
      type(a.type),
  );
  const output = type(action.type);
  return `import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import { NhostAction,NhostWebhookGuard } from '@usex/nestjs-nhost/events'
${[...declarations.values()].join('\n')}
export type ActionInput = { ${inputs.join('; ')} }
export type ActionOutput = ${output}
export abstract class ActionHandler {
 abstract parse(input: unknown): ActionInput
 abstract execute(input: ActionInput): Promise<ActionOutput>
}
@Controller('actions')
@UseGuards(NhostWebhookGuard)
export class ActionsController {
 constructor(private readonly handler: ActionHandler) {}
 @Post('${name}') @NhostAction('${name}')
 handle(@Body() body: {input:unknown}){
 return this.handler.execute(this.handler.parse(body.input))
 }
}`;
}
