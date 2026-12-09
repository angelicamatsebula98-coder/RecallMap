// SYNTHETIC DEMO DATA — two small, invented modules (Data Structures, Java OOP).
// Not real lecture notes or real exam papers.
//
// Relationship type names are fixed strings chosen by this code (never user
// input), because Cypher cannot parameterise a relationship type.
export const SUBJECTS = [
  { id: "ds", name: "Data Structures", description: "Ways to organise and manage data efficiently." },
  { id: "java", name: "Java OOP", description: "Object-oriented programming in Java." }
];

export const CONCEPTS = [
  { id: "recursion", name: "Recursion", description: "A function that solves a problem by calling itself on smaller inputs.", level: "Beginner" },
  { id: "array", name: "Arrays", description: "A sequence of elements stored in indexed positions.", level: "Beginner" },
  { id: "tree", name: "Tree Structures", description: "Hierarchical structures made of nodes and edges.", level: "Intermediate" },
  { id: "bintree", name: "Binary Trees", description: "Trees where every node has at most two children.", level: "Intermediate" },
  { id: "heap", name: "Heap Trees", description: "A specialised tree that follows the heap-order property.", level: "Intermediate" },
  { id: "min", name: "Min Heap", description: "A heap where each parent is less than or equal to its children.", level: "Intermediate" },
  { id: "max", name: "Max Heap", description: "A heap where each parent is greater than or equal to its children.", level: "Intermediate" },
  { id: "pq", name: "Priority Queues", description: "An abstract data type that retrieves items by priority.", level: "Advanced" },
  { id: "sort", name: "Heap Sort", description: "A comparison sorting algorithm based on a heap.", level: "Advanced" },
  { id: "jclass", name: "Classes and Objects", description: "A class is a blueprint; an object is an instance of it.", level: "Beginner" },
  { id: "jenc", name: "Encapsulation", description: "Hiding fields behind methods to protect an object's state.", level: "Beginner" },
  { id: "jinh", name: "Inheritance", description: "A subclass reuses and extends the behaviour of a superclass.", level: "Intermediate" },
  { id: "jiface", name: "Interfaces", description: "A contract of methods that implementing classes must provide.", level: "Intermediate" },
  { id: "jpoly", name: "Polymorphism", description: "One method call behaving differently depending on the object's real type.", level: "Advanced" },
  { id: "jcoll", name: "Java Collections", description: "Ready-made data structures such as ArrayList, HashMap and HashSet.", level: "Intermediate" }
];

export const QUESTIONS = [
  { id: "q1", title: "Explain the difference between a min heap and a max heap.", difficulty: "Medium", year: "2025" },
  { id: "q2", title: "Show how to insert a value into a binary heap.", difficulty: "Hard", year: "2024" },
  { id: "q3", title: "Describe how a priority queue can use a heap.", difficulty: "Medium", year: "2025" },
  { id: "q4", title: "Trace heap sort on the list [5, 3, 8, 1].", difficulty: "Hard", year: "2023" },
  { id: "q5", title: "Compare recursive and iterative tree traversal.", difficulty: "Medium", year: "2024" },
  { id: "jq1", title: "Explain polymorphism using a Java example.", difficulty: "Medium", year: "2025" },
  { id: "jq2", title: "Differentiate an abstract class from an interface.", difficulty: "Hard", year: "2024" },
  { id: "jq3", title: "Write a class that demonstrates encapsulation.", difficulty: "Easy", year: "2025" },
  { id: "jq4", title: "Compare an ArrayList with an array.", difficulty: "Medium", year: "2024" }
];

export const NOTES = [
  { id: "note1", title: "Heap tree lecture summary", excerpt: "A heap is a complete binary tree that maintains an ordering rule." }
];

const rel = (from, to, pairs) => ({ from, to, pairs });

// type -> list of { from label, to label, [from id, to id] pairs }
export const RELATIONSHIPS = {
  CONTAINS: [
    rel("Subject", "Concept", [...CONCEPTS.filter((c) => !c.id.startsWith("j")).map((c) => ["ds", c.id]), ...CONCEPTS.filter((c) => c.id.startsWith("j")).map((c) => ["java", c.id])]),
    rel("Subject", "ExamQuestion", QUESTIONS.map((x) => [x.id.startsWith("jq") ? "java" : "ds", x.id])),
    rel("Subject", "StudyNote", [["ds", "note1"]])
  ],
  PREREQUISITE_FOR: [rel("Concept", "Concept", [
    ["recursion", "tree"], ["tree", "bintree"], ["bintree", "heap"], ["array", "heap"],
    ["heap", "min"], ["heap", "max"], ["heap", "pq"], ["heap", "sort"],
    ["jclass", "jenc"], ["jclass", "jinh"], ["jclass", "jiface"], ["jinh", "jpoly"], ["jiface", "jpoly"],
    ["jclass", "jcoll"], ["array", "jcoll"]            // cross-module: Arrays (Data Structures) -> Java Collections
  ])],
  LEADS_TO: [rel("Concept", "Concept", [["tree", "heap"]])],
  HAS_VARIANT: [rel("Concept", "Concept", [["heap", "min"], ["heap", "max"]])],
  USED_BY: [rel("Concept", "Concept", [["heap", "pq"]])],
  USED_IN: [rel("Concept", "Concept", [["heap", "sort"]])],
  CONTRASTS_WITH: [rel("Concept", "Concept", [["min", "max"]])],
  TESTS: [rel("ExamQuestion", "Concept", [
    ["q1", "min"], ["q1", "max"], ["q2", "heap"], ["q3", "pq"], ["q4", "sort"], ["q4", "heap"], ["q5", "tree"], ["q5", "recursion"],
    ["jq1", "jpoly"], ["jq2", "jiface"], ["jq3", "jenc"], ["jq3", "jclass"], ["jq4", "jcoll"], ["jq4", "array"]
  ])],
  EXPLAINS: [rel("StudyNote", "Concept", [["note1", "heap"], ["note1", "min"]])]
};
