import ts from 'typescript'

function namedProperty(object: ts.ObjectLiteralExpression, name: string) {
  return object.properties.find(property => property.name
    && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
    && property.name.text === name)
}

export function replaceExpectedHtml(source: string, fixtureId: string, html: string): string {
  const file = ts.createSourceFile('fixture.ts', source, ts.ScriptTarget.Latest)
  const matches: ts.ObjectLiteralExpression[] = []
  function visit(node: ts.Node) {
    if (ts.isObjectLiteralExpression(node)) {
      const id = namedProperty(node, 'id')
      if (id && ts.isPropertyAssignment(id) && ts.isStringLiteral(id.initializer) && id.initializer.text === fixtureId) {
        matches.push(node)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)

  const candidates = matches.length > 1
    ? matches.filter(object => namedProperty(object, 'source') || namedProperty(object, 'expectedHtml'))
    : matches
  const [object] = candidates
  if (candidates.length !== 1 || !object) {
    throw new Error(`Expected one fixture object for "${fixtureId}", found ${candidates.length}`)
  }

  const literal = '`' + html.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${') + '`'
  const property = namedProperty(object, 'expectedHtml')
  if (property) {
    if (!ts.isPropertyAssignment(property) || !ts.isTemplateLiteral(property.initializer)) {
      throw new Error(`Expected a template literal for "${fixtureId}".expectedHtml`)
    }
    if (ts.isNoSubstitutionTemplateLiteral(property.initializer) && property.initializer.text === html) return source
    return source.slice(0, property.initializer.getStart(file)) + literal + source.slice(property.initializer.end)
  }

  const close = object.end - 1
  const end = object.properties.end
  const separator = object.properties.hasTrailingComma ? '' : ','
  const trivia = source.slice(end, close)
  const indent = trivia.match(/(?:^|\n)([ \t]*)$/)?.[1] ?? ''
  const newline = trivia.includes('\n') ? '' : '\n'
  const addition = `${newline}  expectedHtml: ${literal},\n${indent}`
  return source.slice(0, end) + separator + trivia + addition + source.slice(close)
}
