import React, { useState, useEffect, useRef } from 'react';
import * as go from 'gojs';
import { v4 as uuidv4 } from 'uuid';
import ExCls from '../../Examples/Pain-Cls-Example.json';
import ExSeg from '../../Examples/MRI-seg-Example.json';
import InstructionDialog from '../dialogs/InstructionDialog';
import QueryExplorerDialog from '../dialogs/QueryExplorerDialog';
import WorkflowImg from '../../assets/WorkFlow.png';
import { generateMultiPageRMLExport } from '../../utils/exportHelpers';
import { shapes, shapeTypesMin } from '../../data/shape';
import { getButtonStyle, getMenuButtonStyle } from '../../styles/buttonStyles';
import { colors } from '../../styles/theme';
import { API_BASE } from '../../config';

interface RightSidebarProps {
  selectedData: {
    key: string | number;
    name: string;
    label: string;
    color: string;
    stroke: string;
    shape: string;
    isSuperNode?: boolean;
  } | null;
  diagramRef: React.RefObject<go.Diagram | null>;
  pages: any[];
  currentPageId: string;
  setPages: (pages: any[]) => void;
  setCurrentPageId: (id: string) => void;
}

interface Dataset {
  url: string;
  title: string;
}

interface Paper {
  id: string;
  label: string;
  paper_title: string;
  paper_year: string;
  paper_url: string;
  authors: string[];
  datasets: Dataset[];
  matchingCount: string;
}

const PREFIXES = `PREFIX t4b: <http://tool4boxology.org/>
PREFIX ft4b: <http://fedTool4boxology.org/>
PREFIX orkgp: <http://orkg.org/predicate/>
PREFIX dct: <http://purl.org/dc/terms/> 
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> 
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>`;

const DEFAULT_QUERY = `${PREFIXES}

SELECT ?boxology ?label
WHERE {
  ?boxology a t4b:Boxology ;
            rdfs:label ?label .
}
LIMIT 100`;

export default function AddonRightSidebar({ selectedData, diagramRef, pages, currentPageId, setPages, setCurrentPageId, isKgGenerated, showToast }: RightSidebarProps) {
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [evaluationsSearched, setEvaluationsSearched] = useState(false);
  const [evaluationsFound, setEvaluationsFound] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasRun, setHasRun] = useState(false);
  const [userBoxologyLabel, setUserBoxologyLabel] = useState('');
  const [paperBoxologyLabel, setPaperBoxologyLabel] = useState('');
  const [papers, setPapers] = useState<Paper[]>([]);

  // Check how many objects are selected and detect links

  const processTypeQuery = `${PREFIXES}

  SELECT ?processType (COUNT(DISTINCT ?patternA) AS ?countInSystemA) (COUNT(DISTINCT ?patternB) AS ?countInSystemB) WHERE {
    {
      ?boxologyA rdfs:label "${userBoxologyLabel}" ;
                t4b:hasPattern ?patternA .
      ?patternA t4b:hasProcess ?processA .
      ?processA a ?processType .
    }
    UNION
    {
      ?boxologyB rdfs:label "${paperBoxologyLabel}" ;
                t4b:hasPattern ?patternB .
      ?patternB t4b:hasProcess ?processB .
      ?processB a ?processType .
    }
  }
  GROUP BY ?processType
  FILTER(?countInSystemA == ?countInSystemB)`

  const sharedPatternTypesQuery =  `${PREFIXES}

            SELECT ?otherBoxology ?otherLabel (COUNT(DISTINCT ?sharedType) AS ?sharedPatternTypes) WHERE {
              ?refBoxology rdfs:label "${userBoxologyLabel}" ;
                          t4b:hasPattern ?refPattern .
              ?refPattern t4b:hasProcess ?refProcess .
              ?refProcess a ?sharedType .

              ?otherBoxology t4b:hasPattern ?otherPattern ;
                            rdfs:label ?otherLabel .
              ?otherPattern t4b:hasProcess ?otherProcess .
              ?otherProcess a ?sharedType .

              FILTER(?otherBoxology != ?refBoxology)
            }
            GROUP BY ?otherBoxology ?otherLabel
            ORDER BY DESC(?sharedPatternTypes)`

  function shortenUri(uri: string): string {
    if (uri.startsWith('http://tool4boxology.org/')) return 't4b:' + uri.slice('http://tool4boxology.org/'.length);
    if (uri.startsWith('http://www.w3.org/2000/01/rdf-schema#')) return 'rdfs:' + uri.slice('http://www.w3.org/2000/01/rdf-schema#'.length);
    return uri;
  }

  function formatBindingValue(binding?: { type: string; value: string }): string {
    if (!binding) return '';
    return binding.type === 'uri' ? shortenUri(binding.value) : binding.value;
  }

  useEffect(() => {
    console.log("Active Section:", activeSection); 
  }, [activeSection]); 

  const runQuery = async (userBoxologyLabel: any, paperBoxologyLabel: string) => {
      setIsRunning(true);
      setError(null);
      console.log(userBoxologyLabel)
      try {
        const sim_box_res = await fetch(`${API_BASE}/api/t4b/sparql`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 
            `${PREFIXES}

            SELECT DISTINCT ?boxology ?otherLabel (SUM(?countInSystemA) AS ?sameCount) WHERE {
              {SELECT DISTINCT ?boxology ?otherLabel ?inputType ?outputType ?processType
                              (COUNT(DISTINCT ?pattern) AS ?countInSystemA) (COUNT(DISTINCT ?patternB) AS ?countInSystemB)
              WHERE {
                ?boxology rdfs:label ?otherLabel ;
                          t4b:hasPattern ?pattern .
                ?pattern rdf:type t4b:DesignPattern .

                OPTIONAL { ?pattern rdfs:label ?patternLabel }
                OPTIONAL {
                  ?pattern t4b:hasInput ?input .
                  OPTIONAL { ?input rdf:type ?inputType }
                }
                OPTIONAL {
                  ?pattern t4b:hasOutput ?output .
                  OPTIONAL { ?output rdf:type ?outputType }
                }
                OPTIONAL {
                  ?pattern t4b:hasProcess ?process .
                  OPTIONAL { ?process rdf:type ?processType }
                }
                
                FILTER(?otherLabel != "${userBoxologyLabel}")
                
                FILTER(?inputType != t4b:Component)
                FILTER(?outputType != t4b:Component)
                FILTER(?processType != t4b:Component)

                OPTIONAL {
                  ?boxologyB rdfs:label "${userBoxologyLabel}" ;
                            t4b:hasPattern ?patternB .
                  ?patternB rdf:type t4b:DesignPattern .

                  OPTIONAL { ?patternB rdfs:label ?patternLabelB }
                  OPTIONAL {
                    ?patternB t4b:hasInput ?inputB .
                    OPTIONAL { ?inputB rdf:type ?inputType }
                  }
                  OPTIONAL {
                    ?patternB t4b:hasOutput ?outputB .
                    OPTIONAL { ?outputB rdf:type ?outputType }
                  }
                  OPTIONAL {
                    ?patternB t4b:hasProcess ?processB .
                    OPTIONAL { ?processB rdf:type ?processType }
                  }
                }
              }
              GROUP BY ?boxology ?otherLabel ?processType ?inputType ?outputType
              ORDER BY ?boxology ?otherLabel ?inputType ?outputType ?processType}

              FILTER(?countInSystemA = ?countInSystemB)
              }
              GROUP BY ?boxology ?otherLabel
              ORDER BY DESC(?sameCount)
            `
          }),
        });
        if (!sim_box_res.ok) {
          const text = await sim_box_res.text().catch(() => '');
          throw new Error(`Query failed (${sim_box_res.status}): ${text || sim_box_res.statusText}`);
        }
        const sim_box_data = await sim_box_res.json();
  
        if (typeof sim_box_data?.boolean === 'boolean') {
          console.log(['result'])//setColumns(['result']);
          console.log([{ result: String(sim_box_data.boolean) }])//setRows([{ result: String(data.boolean) }]);
          return;
        }
        /*if (!Array.isArray(data?.results?.bindings)) {
          throw new Error('The endpoint did not return SPARQL SELECT results.');
        }*/
  
        const vars: string[] = sim_box_data?.head?.vars || [];
        console.log(sim_box_data?.results?.bindings)
        const sim_box_bindings: Record<string, { type: string; value: string }>[] = sim_box_data?.results?.bindings || [];
        console.log(vars) // setColumns(vars);
        const unique = new Map<string, Paper>();

        for (const sim_box_binding of sim_box_bindings) {
          const id = sim_box_binding.boxology?.value;
          if (!id) continue;

          const paper_res = await fetch(`${API_BASE}/api/t4b/sparql`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: 
              `${PREFIXES}

              SELECT ?paper_title ?paper_year ?paper_url ?author_name ?dataset_title ?dataset_url WHERE {

                ?boxology rdfs:label "${sim_box_binding.otherLabel.value}".

                ?evaluation ft4b:evaluatesBoxology ?boxology ;
                    ft4b:evaluatesPaper ?paper ;
                    ft4b:evaluatesDataset ?dataset .

                ?paper rdfs:label ?paper_title ;
                  orkgp:P29 ?paper_year ;
                  orkgp:url ?paper_url ;
                  orkgp:P6 ?paper_author .

                ?paper_author rdfs:label ?author_name .

                ?dataset dct:title ?dataset_title ;
                  dct:source ?dataset_url .
              }

              `
            }),
          });
          if (!paper_res.ok) {
            const text = await paper_res.text().catch(() => '');
            throw new Error(`Query failed (${paper_res.status}): ${text || paper_res.statusText}`);
          }
          const paper_data = await paper_res.json();

          if (typeof paper_data?.boolean === 'boolean') {
            console.log(['result'])//setColumns(['result']);
            console.log([{ result: String(paper_data.boolean) }])//setRows([{ result: String(data.boolean) }]);
            return;
          }

          const paper_vars: string[] = paper_data?.head?.vars || [];
          console.log(paper_data?.results?.bindings)
          const paper_bindings: Record<string, { type: string; value: string }>[] = paper_data?.results?.bindings || [];
          console.log(paper_vars) // setColumns(vars);
          
          if (Array.isArray(paper_bindings) && paper_bindings.length === 0) continue;

          const paper_authors: string[] = []
          const datasets: Dataset[] = []

          for (const paper_binding of paper_bindings) {
            if (!paper_authors.includes(paper_binding.author_name?.value)) {
                paper_authors.push(paper_binding.author_name?.value);
            }

            const dataset: Dataset = {url: paper_binding.dataset_url?.value, title: paper_binding.dataset_title?.value}
            if (datasets.length == 0) {
              datasets.push(dataset);
              continue;
            }

            var dataset_found = false;
            for (const old_dataset of datasets){
              if (old_dataset.url == dataset.url && old_dataset.title == dataset.title) {
                dataset_found = true;
                break;
              }
            }

            if (!dataset_found) datasets.push(dataset);
          }

          var paper_url = paper_bindings[0].paper_url?.value || '';
          if (paper_url.startsWith('doi.org')){
            paper_url = 'http://' + paper_url;
          }
          
          unique.set(id, {
            id,
            label: sim_box_binding.otherLabel?.value || id,
            matchingCount: sim_box_binding.sameCount?.value || '0',
            paper_title: paper_bindings[0].paper_title?.value || 'No Title',
            paper_year: paper_bindings[0].paper_year?.value || 'None',
            paper_url: paper_url,
            authors: paper_authors,
            datasets: datasets,
          });
        }
        setPapers(Array.from(unique.values()));
        console.log(papers)
        setHasRun(true);
        setEvaluationsSearched(true);

      } catch (err: any) {
        setError(err?.message || 'Query failed. Is the backend / Virtuoso endpoint reachable?');
        setEvaluationsFound(false);
        setEvaluationsSearched(true);
        setHasRun(true);
      } finally {
        setIsRunning(false);
      }
    };

  const searchForEvaluations = () => {
    setEvaluationsSearched(true);
    setEvaluationsFound(true);
    setUserBoxologyLabel(diagramRef.current.model.label);
    //console.log(diagramRef.current);
    //console.log(diagramRef.current.model);
    //console.log(diagramRef.current.model.label);
    console.log(currentPageId);
    // Get current page
    const currentPage = pages.find((p) => p.id === currentPageId);
    console.log(currentPage.boxologyLabel)

    setPaperBoxologyLabel('Pain-Classification');
    //setQueryText(processTypeQuery);
    //console.log(queryText)
    runQuery(currentPage.boxologyLabel, 'Pain-Classification');

    //TODO: Run queries and display results
    /*python file with 
    query = "ASK WHERE { " + query + " .}"
		sparql.setReturnFormat(JSON)
		sparql.setQuery(query)
		results = sparql.query().convert()*/
  }

  const displayNoKgError = () => {
    showToast('No Knowledge Graph is available to search for linked Papers. Create the KG first.', 'warning');
  }

  const activePaperSection: any[] = [];

  /*setPaperButtons(
    
  ); */

  return (
    <div
      style={{
        width: 300,
        background: '#f9f9f9',
        padding: 12,
        overflowY: 'auto',
        height: '100%',
        borderLeft: '1px solid #ddd',
        fontSize: '13px'
      }}
    >
      {!evaluationsSearched && !isKgGenerated && (
        <div style={{ marginBottom: 12, padding: 12, background: '#ffffff', borderRadius: 14, border: '1px solid #e5e7eb' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', fontSize: 14, fontWeight: 700, color: '#6b7280', marginBottom: 10}}>
            <span>No KG found!</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#64748b' }}>
                No Knowledge Graph found! Please generate the KG before searching for linked papers.
            </span>
          </div>
          <button onClick={() => displayNoKgError()} style={getButtonStyle()}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span>Search</span>
            </div>
          </button>
        </div>
      )}
      {!evaluationsSearched && isKgGenerated && (
        <div style={{ marginBottom: 12, padding: 12, background: '#ffffff', borderRadius: 14, border: '1px solid #e5e7eb' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', fontSize: 14, fontWeight: 700, color: '#6b7280', marginBottom: 10}}>
            <span>KG ready!</span>
            <span style={{ fontSize: 12, fontWeight: 500, color: '#64748b' }}>
                Knowledge Graph is generated. You can now search for linked papers.
            </span>
          </div>
          <button onClick={() => searchForEvaluations()} style={getButtonStyle()}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span>Search</span>
            </div>
          </button>
        </div>
      )}
      {(evaluationsSearched && evaluationsFound) && (
        <div style={{ marginBottom: 12, padding: 12, background: '#ffffff', borderRadius: 14, border: '1px solid #e5e7eb' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#6b7280', marginBottom: 10, letterSpacing: 0.6 }}>
            LINKED PAPERS
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {papers.map((paper) => {
              const isOpen = activeSection === paper.id;
              return(
              <React.Fragment key={paper.id}>
                <button onClick={() => setActiveSection(paper.id)} style={getMenuButtonStyle(isOpen)}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                    <span>{paper.paper_title}</span>
                  </div>
                </button>
                {isOpen && (
                  <div style={{ marginBottom: 12, padding: 8, background: '#fff', borderRadius: 6, border: '1px solid #eee' }}>
                    <strong style={{ display: 'block', marginBottom: 6, fontWeight: '600', fontSize: '14px', color: '#1b1b1bff' }}>{paper.paper_title}</strong>
                    {paper.authors.map((author) => {
                      return(
                        <p style={{ fontSize: 12, color: '#555'}}>
                          <strong>Author:</strong> {author}
                        </p>
                      );
                    })}
                    <p style={{ fontSize: 12, color: '#555'}}>
                      <strong>Year:</strong> {paper.paper_year}
                    </p>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <a style={getButtonStyle()} href={paper.paper_url}>Link to Paper</a>
                    </div>
                    {paper.datasets.map((dataset) => {
                      return(
                        <div style={{ display: 'flex', gap: 8 }}>
                          <a style={getButtonStyle()} href={dataset.url}>{dataset.title}</a>
                        </div>
                      );
                    })}
                  </div>
                )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}
      {(evaluationsSearched && !evaluationsFound) && (
        <div style={{ marginBottom: 12, padding: 12, background: '#ff4f4f', borderRadius: 14, border: '1px solid #e5e7eb' }}>
            <div style={{display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', fontSize: 14, fontWeight: 700, color: '#7a0000', marginBottom: 10}}>
              <span>No Linked Papers found!</span>
              <span style={{ fontSize: 12, fontWeight: 500, color: '#fff3f3' }}>
                  It seems no similar Boxology has been evaluated in a paper in the database. 
                  This does not mean that no such paper exists.
              </span>
            </div>
            <button onClick={() => searchForEvaluations()} style={getButtonStyle()}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <span>Search again</span>
              </div>
            </button>
          </div>
      )}
    </div>
  );
}