import { describe, expect, test } from 'bun:test';
import { encodePlantUml, transpilePlantUmlToMermaid } from '../plugins/plantuml';

describe('PlantUML Offline-First Engine', () => {
  test('encodes PlantUML source using DEFLATE + PlantUML 6-bit alphabet', () => {
    const encoded = encodePlantUml('Alice -> Bob: Hello');
    expect(encoded.length).toBeGreaterThan(8);
    expect(encoded).toMatch(/^[0-9A-Za-z_-]+$/);
  });

  test('transpiles PlantUML class diagram to valid Mermaid classDiagram', () => {
    const mermaid = transpilePlantUmlToMermaid(`
      class Evaluador {
        + evaluar(): void
      }
      interface Regla {
        + validar(): boolean
      }
      Evaluador --> Regla : aplica
    `);
    expect(mermaid).not.toBeNull();
    expect(mermaid).toContain('classDiagram');
    expect(mermaid).toContain('class Evaluador');
    expect(mermaid).toContain('<<interface>>');
    expect(mermaid).toContain('Evaluador --> Regla : aplica');
  });

  test('transpiles PlantUML sequence diagram to Mermaid sequenceDiagram', () => {
    const mermaid = transpilePlantUmlToMermaid(`
      participant Cliente
      participant Worker
      Cliente -> Worker : subir zip
      Worker --> Cliente : listo
    `);
    expect(mermaid).toContain('sequenceDiagram');
    expect(mermaid).toContain('Cliente->>Worker: subir zip');
    expect(mermaid).toContain('Worker-->>Cliente: listo');
  });
});
