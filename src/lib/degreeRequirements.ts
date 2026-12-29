export type ModuleCategory =
  "school-package" | "major-core" | "major-elective" | "minor-core" | "minor-elective";

export interface CourseRequirementItem {
  code: string;
  nameEn: string;
  nameZh: string;
  credits: number;
  category: ModuleCategory;
  note?: string;
  /** Mutually-exclusive, cross-listed, honours, or exempting course codes that satisfy this requirement. */
  equivalentCodes?: readonly string[];
}

export type ModuleConstraint =
  | {
      type: "min-credits-by-note";
      notePrefix: string;
      minCredits: number;
      label: string;
    }
  | {
      type: "min-credits-by-prefix";
      prefix: string;
      minCredits: number;
      label: string;
    }
  | {
      type: "min-credits-by-level";
      minLevel: number;
      minCredits: number;
      label: string;
    }
  | {
      type: "course-pair-any-of";
      pairs: readonly (readonly string[])[];
      label: string;
    }
  | {
      type: "all-courses-required";
      codes: readonly string[];
      label: string;
    };

export interface ModuleRule {
  id: ModuleCategory;
  label: string;
  requiredCredits: number;
  estimatedCourseCredits?: number;
  ruleHint?: string;
  /** Structured constraints enforced when checking whether a module is truly complete. */
  constraints?: readonly ModuleConstraint[];
}

export interface ProgramPlan {
  id: string;
  name: string;
  type: "major" | "minor";
  schemeCreditsRequired: number;
  universityTotalReference?: number;
  modules: ModuleRule[];
  courses: CourseRequirementItem[];
}

/** Curated CUHKSZ major study schemes manually transcribed from official scheme documents. */
export const MAJOR_PLANS: ProgramPlan[] = [
  {
    id: "cse-2026",
    name: "Computer Science and Engineering 计算机科学与技术 (2026-27+)",
    type: "major",
    schemeCreditsRequired: 70,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 学院课程 School Package",
        requiredCredits: 23,
        estimatedCourseCredits: 3,
        ruleHint: "CSC1001+1002 或 CSC1003+1004 二选一；STA2001/2001H 二选一",
        constraints: [
          {
            type: "course-pair-any-of",
            pairs: [
              ["CSC1001", "CSC1002"],
              ["CSC1003", "CSC1004"],
            ],
            label: "须配套修读 CSC1001+CSC1002 或 CSC1003+CSC1004",
          },
        ],
      },
      {
        id: "major-core",
        label: "2. 必修科目 Major Required Courses",
        requiredCredits: 20,
        estimatedCourseCredits: 3,
        ruleHint: "CSC3001, 3060, 3200, 3150, 4120/4120H, DDA3020/3020H",
        constraints: [
          {
            type: "all-courses-required",
            codes: ["CSC3001", "CSC3060", "CSC3150", "CSC3200", "CSC4120", "DDA3020"],
            label: "须完成全部 6 门专业必修课程（含等效荣誉课）",
          },
        ],
      },
      {
        id: "major-elective",
        label: "3. 选修科目 Major Elective Courses",
        requiredCredits: 27,
        estimatedCourseCredits: 3,
        ruleHint: "共 27 学分，其中 (a) 组不少于 18 学分，其余 9 学分可从 (a) 或 (b) 任选",
        constraints: [
          {
            type: "min-credits-by-note",
            notePrefix: "Group (a)",
            minCredits: 18,
            label: "(a) 组课程不少于 18 学分",
          },
        ],
      },
    ],
    courses: [
      // School Package
      {
        code: "CSC1001",
        nameEn: "Introduction to Computer Science: Programming Methodology",
        nameZh: "计算机科学导论：程序设计方法",
        credits: 3,
        category: "school-package",
        note: "与 CSC1003 二选一",
        equivalentCodes: ["CSC1003"],
      },
      {
        code: "CSC1002",
        nameEn: "Computational Laboratory",
        nameZh: "计算机实验",
        credits: 1,
        category: "school-package",
        note: "与 CSC1004 二选一",
        equivalentCodes: ["CSC1004"],
      },
      {
        code: "CSC1003",
        nameEn: "Introduction to Computer Science and Java Programming",
        nameZh: "计算机科学与Java程序设计导论",
        credits: 3,
        category: "school-package",
        note: "与 CSC1001 二选一",
        equivalentCodes: ["CSC1001"],
      },
      {
        code: "CSC1004",
        nameEn: "Computational Laboratory Using Java",
        nameZh: "Java程序设计实验",
        credits: 1,
        category: "school-package",
        note: "与 CSC1002 二选一",
        equivalentCodes: ["CSC1002"],
      },
      {
        code: "DDA1000",
        nameEn: "Freshmen Induction and Academic Planning",
        nameZh: "新生启导与学业规划",
        credits: 1,
        category: "school-package",
      },
      {
        code: "DDA2001",
        nameEn: "Introduction to Data Science",
        nameZh: "数据科学基础",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微积分(一)",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT1002",
        nameEn: "Calculus II",
        nameZh: "微积分(二)",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT2041",
        nameEn: "Linear Algebra and Applications",
        nameZh: "线性代数与应用",
        credits: 3,
        category: "school-package",
      },
      {
        code: "PHY1001",
        nameEn: "Mechanics",
        nameZh: "力学",
        credits: 3,
        category: "school-package",
      },
      {
        code: "STA2001",
        nameEn: "Probability and Statistics I",
        nameZh: "概率及统计(一)",
        credits: 3,
        category: "school-package",
        note: "可选 STA2001H",
        equivalentCodes: ["STA2001H"],
      },
      {
        code: "STA2001H",
        nameEn: "Honours Probability and Statistics I",
        nameZh: "概率及统计荣誉课程(一)",
        credits: 3,
        category: "school-package",
        equivalentCodes: ["STA2001"],
      },

      // Major Required
      {
        code: "CSC3001",
        nameEn: "Discrete Mathematics",
        nameZh: "离散数学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "CSC3060",
        nameEn: "Introduction to Computer Systems",
        nameZh: "计算机系统导论",
        credits: 4,
        category: "major-core",
      },
      {
        code: "CSC3150",
        nameEn: "Operating System",
        nameZh: "操作系统",
        credits: 3,
        category: "major-core",
      },
      {
        code: "CSC3200",
        nameEn: "Data Structures and Advanced Programming",
        nameZh: "数据结构与高级程序设计",
        credits: 4,
        category: "major-core",
      },
      {
        code: "CSC4120",
        nameEn: "Design and Analysis of Algorithms",
        nameZh: "算法设计及分析",
        credits: 3,
        category: "major-core",
        note: "可选 CSC4120H",
        equivalentCodes: ["CSC4120H"],
      },
      {
        code: "DDA3020",
        nameEn: "Machine Learning",
        nameZh: "机器学习",
        credits: 3,
        category: "major-core",
        note: "可选 DDA3020H",
        equivalentCodes: ["DDA3020H"],
      },

      // Major Elective
      {
        code: "CSC2003",
        nameEn: "Introduction to Java Programming",
        nameZh: "Java程序设计导论",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3002",
        nameEn: "C/C++ Programming",
        nameZh: "C/C++程序设计",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3120",
        nameEn: "Principles of Programming Languages",
        nameZh: "程序设计语言原理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3170",
        nameEn: "Database System",
        nameZh: "数据库系统",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3180",
        nameEn: "Fundamentals of Artificial Intelligence",
        nameZh: "人工智能之基本原理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC4001",
        nameEn: "Software Engineering",
        nameZh: "软件工程",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC4100",
        nameEn: "Natural Language Processing",
        nameZh: "自然语言处理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "DDA4080",
        nameEn: "Capstone Project",
        nameZh: "毕业设计",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "DDA4220",
        nameEn: "Deep Learning and Applications",
        nameZh: "深度学习与应用",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "ECE4016",
        nameEn: "Computer Networks",
        nameZh: "计算机网络",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "FIN3380",
        nameEn: "Financial Data Analysis with AI Tools",
        nameZh: "金融数据分析与AI工具",
        credits: 3,
        category: "major-elective",
        note: "Group (b)",
      },
      {
        code: "STA3005",
        nameEn: "Statistical Computing",
        nameZh: "统计计算",
        credits: 3,
        category: "major-elective",
        note: "Group (b)",
      },
    ],
  },
  {
    id: "econ-biz-2026",
    name: "Economics - Business Economics 经济学（商务经济学专修）",
    type: "major",
    schemeCreditsRequired: 69,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 学院课程 Required School Package",
        requiredCredits: 27,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-core",
        label: "2. 必修科目 Major Required Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-elective",
        label: "3. 选修科目 Major Elective Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
        ruleHint: "至少 12 学分来自 ECO 开头科目；2027-28 第一学期前修读 ECO3390 为 2 学分",
        constraints: [
          {
            type: "min-credits-by-prefix",
            prefix: "ECO",
            minCredits: 12,
            label: "ECO 开头选修课程不少于 12 学分",
          },
        ],
      },
    ],
    courses: [
      // School Package
      {
        code: "ACT2111",
        nameEn: "Introductory Financial Accounting",
        nameZh: "财务会计导论",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ACT4253",
        nameEn: "Business Ethics and Corporate Social Responsibility",
        nameZh: "商业道德与企业社会责任",
        credits: 3,
        category: "school-package",
      },
      {
        code: "DMS2030",
        nameEn: "Operations Management",
        nameZh: "运营管理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ECO2011",
        nameEn: "Introductory Microeconomics",
        nameZh: "微观经济学导论",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ECO2121H",
        nameEn: "Honours Introductory Statistics",
        nameZh: "统计学导论荣誉课程",
        credits: 3,
        category: "school-package",
        note: "通过 STA2001/2001H 可豁免",
        equivalentCodes: ["STA2001", "STA2001H"],
      },
      {
        code: "FIN2010",
        nameEn: "Financial Management",
        nameZh: "财务管理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MGT2020",
        nameEn: "Principles of Management",
        nameZh: "管理原理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MIS2051",
        nameEn: "Intelligent Business Technologies: An Introduction",
        nameZh: "智能商务技术：概论",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MKT2010",
        nameEn: "Marketing Management",
        nameZh: "市场管理",
        credits: 3,
        category: "school-package",
      },

      // Major Required
      {
        code: "ECO2021",
        nameEn: "Introductory Macroeconomics",
        nameZh: "宏观经济学导论",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3011",
        nameEn: "Intermediate Microeconomics",
        nameZh: "中级微观经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3021",
        nameEn: "Intermediate Macroeconomics",
        nameZh: "中级宏观经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3080",
        nameEn: "Machine Learning for Business",
        nameZh: "商业运用中的机器学习",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3090",
        nameEn: "Machine Learning for Financial Economics",
        nameZh: "机器学习与金融经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3121",
        nameEn: "Introductory Econometrics",
        nameZh: "计量经济学导论",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微积分(一)",
        credits: 3,
        category: "major-core",
      },

      // Major Elective
      {
        code: "ECO3110",
        nameEn: "Behavioral Economics",
        nameZh: "行为经济学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3150",
        nameEn: "Digital Economics: Theory and Applications",
        nameZh: "数字经济学：理论与应用",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3160",
        nameEn: "Game Theory and Business Strategy",
        nameZh: "博弈论与商业战略",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3211",
        nameEn: "Quantitative Methods for Policy Evaluation",
        nameZh: "政策评估的计量方法",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3390",
        nameEn: "Directed Reading in Economics",
        nameZh: "经济学指导阅读",
        credits: 2,
        category: "major-elective",
        note: "2027-28 第一学期前修读为 2 学分",
      },
      {
        code: "ECO3430",
        nameEn: "Public Finance",
        nameZh: "财政学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3610",
        nameEn: "International Trade",
        nameZh: "国际贸易",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3710",
        nameEn: "China Economy",
        nameZh: "中国经济",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO4121",
        nameEn: "Intermediate Econometrics",
        nameZh: "中级计量经济学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "FIN4210",
        nameEn: "Corporate Finance",
        nameZh: "公司金融学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT2040",
        nameEn: "Linear Algebra",
        nameZh: "线性代数",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "STA3010",
        nameEn: "Regression Analysis",
        nameZh: "回归分析",
        credits: 3,
        category: "major-elective",
      },
    ],
  },
  {
    id: "econ-sci-2026",
    name: "Economics - Economic Science (Honours) 经济学（经济科学荣誉方向）",
    type: "major",
    schemeCreditsRequired: 63,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 学院课程 Required School Package",
        requiredCredits: 6,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-core",
        label: "2. 必修科目 Major Required Courses",
        requiredCredits: 36,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-elective",
        label: "3. 选修科目 Major Elective Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
      },
    ],
    courses: [
      // School Package
      {
        code: "ECO3011",
        nameEn: "Intermediate Microeconomics",
        nameZh: "中级微观经济学",
        credits: 3,
        category: "school-package",
      },
      {
        code: "STA2001",
        nameEn: "Probability and Statistics I",
        nameZh: "概率及统计(一)",
        credits: 3,
        category: "school-package",
        note: "可选 STA2001H",
        equivalentCodes: ["STA2001H"],
      },

      // Major Required
      {
        code: "BMA2010",
        nameEn: "Programming for Business",
        nameZh: "商业编程",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3021",
        nameEn: "Intermediate Macroeconomics",
        nameZh: "中级宏观经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3080",
        nameEn: "Machine Learning for Business",
        nameZh: "商业运用中的机器学习",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3090",
        nameEn: "Machine Learning for Financial Economics",
        nameZh: "机器学习与金融经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3121",
        nameEn: "Introductory Econometrics",
        nameZh: "计量经济学导论",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3211",
        nameEn: "Quantitative Methods for Policy Evaluation",
        nameZh: "政策评估的计量方法",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO4121",
        nameEn: "Intermediate Econometrics",
        nameZh: "中级计量经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微积分(一)",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1002B",
        nameEn: "Calculus II (B)",
        nameZh: "微积分(二)(B)",
        credits: 3,
        category: "major-core",
        note: "通过 MAT1002 可豁免",
        equivalentCodes: ["MAT1002"],
      },
      {
        code: "MAT2040",
        nameEn: "Linear Algebra",
        nameZh: "线性代数",
        credits: 3,
        category: "major-core",
      },
      {
        code: "SME4001",
        nameEn: "Honours Thesis",
        nameZh: "荣誉论文",
        credits: 3,
        category: "major-core",
      },
      {
        code: "STA2002",
        nameEn: "Probability and Statistics II",
        nameZh: "概率及统计(二)",
        credits: 3,
        category: "major-core",
        note: "可选 STA2002H",
        equivalentCodes: ["STA2002H"],
      },

      // Major Elective
      {
        code: "ECO3160",
        nameEn: "Game Theory and Business Strategy",
        nameZh: "博弈论与商业战略",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3430",
        nameEn: "Public Finance",
        nameZh: "财政学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3650",
        nameEn: "Development Economics",
        nameZh: "发展经济学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO4001",
        nameEn: "Environmental Economics and Policy",
        nameZh: "环境经济学与政策",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT3007",
        nameEn: "Optimization",
        nameZh: "最优化",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT3280",
        nameEn: "Probability Theory",
        nameZh: "概率论",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "STA3020",
        nameEn: "Statistical Inference",
        nameZh: "统计推断",
        credits: 3,
        category: "major-elective",
      },
    ],
  },
];

/** Curated CUHKSZ minor study schemes (plus the explicit "No Minor" option). */
export const MINOR_PLANS: ProgramPlan[] = [
  {
    id: "none",
    name: "无副修 No Minor",
    type: "minor",
    schemeCreditsRequired: 0,
    modules: [],
    courses: [],
  },
  {
    id: "urm-2023",
    name: "Minor in Urban Management 城市管理副修 (2023-24+)",
    type: "minor",
    schemeCreditsRequired: 18,
    modules: [
      {
        id: "minor-core",
        label: "1. 副修必修科目 Minor Required Courses",
        requiredCredits: 9,
        estimatedCourseCredits: 3,
        ruleHint: "URM2010, URM2040, URM3010",
        constraints: [
          {
            type: "all-courses-required",
            codes: ["URM2010", "URM2040", "URM3010"],
            label: "须完成全部 3 门副修必修课程",
          },
        ],
      },
      {
        id: "minor-elective",
        label: "2. 副修选修科目 Minor Elective Courses",
        requiredCredits: 9,
        estimatedCourseCredits: 3,
        ruleHint: "选修 9 学分，其中至少 3 学分为 3000+ 程度及 3 学分为 4000 程度",
        constraints: [
          {
            type: "min-credits-by-level",
            minLevel: 3000,
            minCredits: 6,
            label: "3000+ 程度课程合计不少于 6 学分（含 4000 程度）",
          },
          {
            type: "min-credits-by-level",
            minLevel: 4000,
            minCredits: 3,
            label: "4000 程度课程不少于 3 学分",
          },
        ],
      },
    ],
    courses: [
      // Required (9 units)
      {
        code: "URM2010",
        nameEn: "Cities, Society and Environment",
        nameZh: "城市、社会与环境",
        credits: 3,
        category: "minor-core",
      },
      {
        code: "URM2040",
        nameEn: "Principles and Application of GIS in Urban Management",
        nameZh: "城市管理地理信息系统的原理和应用",
        credits: 3,
        category: "minor-core",
      },
      {
        code: "URM3010",
        nameEn: "Urban Sustainability",
        nameZh: "城市可持续性",
        credits: 3,
        category: "minor-core",
      },

      // Elective (9 units total, >=3 units at 3000+, >=3 units at 4000)
      {
        code: "GEB2503",
        nameEn: "Smart City Fundamentals",
        nameZh: "智慧城市初探",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEB3201",
        nameEn: "Global Environmental Challenges",
        nameZh: "全球环境挑战",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "GEC2111",
        nameEn: "Social History of Guangdong-Hong Kong-Macao Greater Bay Area",
        nameZh: "粤港澳大湾区社会史",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEC2114",
        nameEn: "The History of Hong Kong",
        nameZh: "香港历史",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEC3104",
        nameEn: "Tradition and Modernity: Cities in Chinese History",
        nameZh: "传统与现代：明清以来的中国城市史",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "GLB3060",
        nameEn: "Global Change and Environmental Sustainability",
        nameZh: "全球变化与环境可持续性",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM2020",
        nameEn: "Urban Economics",
        nameZh: "城市经济学",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "URM2110",
        nameEn: "Introduction to Urban Remote Sensing",
        nameZh: "城市遥感简介",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "URM3020",
        nameEn: "Research Methods for Urban Studies",
        nameZh: "城市学研究方法",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3030",
        nameEn: "Urban Environmental Management and Policy",
        nameZh: "城市环境管理与政策",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3110",
        nameEn: "Urban History and Culture",
        nameZh: "城市历史与文化学",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3120",
        nameEn: "Population, Urbanization and Sustainability",
        nameZh: "人口、城市化与可持续性",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3130",
        nameEn: "Globalization and Cities",
        nameZh: "全球化与城市",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM4010",
        nameEn: "Smart Cities and Management",
        nameZh: "智慧城市管理",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4020",
        nameEn: "Urban Data and Informatics",
        nameZh: "城市数据与分析学",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4030",
        nameEn: "Urban Management and Public Policy",
        nameZh: "城市管理与公共政策",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4110",
        nameEn: "Urban Security and Risk Management",
        nameZh: "城市安全与风险管理",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4120",
        nameEn: "Urban Housing and Land Market",
        nameZh: "城市住房与土地市场",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4130",
        nameEn: "Urban Transportation System",
        nameZh: "城市交通运输系统",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4140",
        nameEn: "Regional Development of the Guangdong-Hong Kong-Macao Greater Bay Area",
        nameZh: "粤港澳大湾区区域发展",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4150",
        nameEn: "Urban Spatial Analysis and Modeling",
        nameZh: "城市空间分析与建模",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4160",
        nameEn: "Special Topics in Urban Studies and Management",
        nameZh: "城市研究与管理专题",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
    ],
  },
];

export const DEMO_PROGRESS_PRESET = {
  majorId: "econ-biz-2026",
  minorId: "urm-2023",
  completedCodes: ["ACT2111", "ECO2011", "MAT1001", "ECO2021", "ECO3011", "URM2010", "URM2040"],
};

export interface ConstraintCheckResult {
  label: string;
  satisfied: boolean;
  detail: string;
}

export interface ModuleRuleEvaluation {
  /** True when every structured constraint is met (and no unmodeled ruleHint remains unverified). */
  satisfied: boolean;
  /** True when the module declares a free-text ruleHint without structured constraints. */
  needsManualVerification: boolean;
  checks: ConstraintCheckResult[];
  unmetChecks: ConstraintCheckResult[];
}

export interface PlannedCourseMatchSummary {
  matchedCodes: string[];
  unmatchedCodes: string[];
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function getEquivalenceGroup(course: CourseRequirementItem): string[] {
  const primary = normalizeCode(course.code);
  const group: string[] = primary ? [primary] : [];
  if (course.equivalentCodes) {
    for (const eq of course.equivalentCodes) {
      const clean = normalizeCode(eq);
      if (clean && !group.includes(clean)) {
        group.push(clean);
      }
    }
  }
  return group;
}

function extractCourseLevel(code: string): number | null {
  const match = /(\d{4})/.exec(code);
  if (!match?.[1]) return null;
  const level = Number(match[1]);
  return Number.isFinite(level) ? level : null;
}

function sumMatchingCompletedCredits(
  courses: readonly CourseRequirementItem[],
  completed: ReadonlySet<string>,
  predicate: (course: CourseRequirementItem) => boolean,
): number {
  const claimed = new Set<string>();
  let total = 0;

  for (const course of courses) {
    const group = getEquivalenceGroup(course);
    if (group.length === 0) continue;
    if (group.some((code) => claimed.has(code))) continue;
    if (!group.some((code) => completed.has(code))) continue;

    for (const code of group) claimed.add(code);
    if (predicate(course) && Number.isFinite(course.credits) && course.credits > 0) {
      total += course.credits;
    }
  }

  return total;
}

/**
 * Evaluates a module's structured constraints against the student's completed courses.
 * Prevents modules with `ruleHint` constraints from being marked complete from raw credits alone.
 */
export function evaluateModuleConstraints(
  rule: Pick<ModuleRule, "ruleHint" | "constraints">,
  moduleCourses: readonly CourseRequirementItem[],
  completedSet: ReadonlySet<string>,
): ModuleRuleEvaluation {
  const normalizedCompleted = new Set<string>();
  for (const code of completedSet) {
    const clean = normalizeCode(code);
    if (clean) normalizedCompleted.add(clean);
  }

  const constraints = rule.constraints;
  if (!constraints || constraints.length === 0) {
    const hasUnmodeledHint = typeof rule.ruleHint === "string" && rule.ruleHint.trim().length > 0;
    return {
      satisfied: !hasUnmodeledHint,
      needsManualVerification: hasUnmodeledHint,
      checks: [],
      unmetChecks: [],
    };
  }

  const courseByCode = new Map<string, CourseRequirementItem>();
  for (const course of moduleCourses) {
    const clean = normalizeCode(course.code);
    if (clean && !courseByCode.has(clean)) {
      courseByCode.set(clean, course);
    }
  }

  const checks: ConstraintCheckResult[] = constraints.map((constraint) => {
    switch (constraint.type) {
      case "min-credits-by-note": {
        const prefixLower = constraint.notePrefix.trim().toLowerCase();
        const earned = sumMatchingCompletedCredits(moduleCourses, normalizedCompleted, (course) =>
          (course.note ?? "").trim().toLowerCase().startsWith(prefixLower),
        );
        const satisfied = earned >= constraint.minCredits;
        return {
          label: constraint.label,
          satisfied,
          detail: `当前 ${earned}/${constraint.minCredits} 学分`,
        };
      }
      case "min-credits-by-prefix": {
        const prefixUpper = normalizeCode(constraint.prefix);
        const earned = sumMatchingCompletedCredits(moduleCourses, normalizedCompleted, (course) =>
          normalizeCode(course.code).startsWith(prefixUpper),
        );
        const satisfied = earned >= constraint.minCredits;
        return {
          label: constraint.label,
          satisfied,
          detail: `当前 ${earned}/${constraint.minCredits} 学分`,
        };
      }
      case "min-credits-by-level": {
        const earned = sumMatchingCompletedCredits(moduleCourses, normalizedCompleted, (course) => {
          const level = extractCourseLevel(normalizeCode(course.code));
          return level !== null && level >= constraint.minLevel;
        });
        const satisfied = earned >= constraint.minCredits;
        return {
          label: constraint.label,
          satisfied,
          detail: `当前 ${earned}/${constraint.minCredits} 学分`,
        };
      }
      case "course-pair-any-of": {
        const satisfied = constraint.pairs.some((pair) =>
          pair.every((code) => normalizedCompleted.has(normalizeCode(code))),
        );
        return {
          label: constraint.label,
          satisfied,
          detail: satisfied ? "已满足配套组合" : "尚未完整修读任一配套组合",
        };
      }
      case "all-courses-required": {
        const missing: string[] = [];
        for (const rawCode of constraint.codes) {
          const code = normalizeCode(rawCode);
          const item = courseByCode.get(code);
          const group = item ? getEquivalenceGroup(item) : [code];
          if (!group.some((candidate) => normalizedCompleted.has(candidate))) {
            missing.push(code);
          }
        }
        const satisfied = missing.length === 0;
        return {
          label: constraint.label,
          satisfied,
          detail: satisfied ? "全部必修均已完成" : `未完成：${missing.join(", ")}`,
        };
      }
    }
  });

  const unmetChecks = checks.filter((check) => !check.satisfied);
  return {
    satisfied: unmetChecks.length === 0,
    needsManualVerification: false,
    checks,
    unmetChecks,
  };
}

/**
 * Partitions current timetable planned courses into those matched by the selected program plans
 * (directly or via `equivalentCodes`) and those unmatched (e.g. GE / free electives / other majors),
 * excluding courses already marked as completed.
 */
export function partitionPlannedCourses(
  plans: readonly ProgramPlan[],
  plannedCourseCodes: readonly string[],
  completedSet: ReadonlySet<string>,
): PlannedCourseMatchSummary {
  const normalizedCompleted = new Set<string>();
  for (const code of completedSet) {
    const clean = normalizeCode(code);
    if (clean) normalizedCompleted.add(clean);
  }

  const recognizedCodes = new Set<string>();
  for (const plan of plans) {
    for (const course of plan.courses) {
      for (const code of getEquivalenceGroup(course)) {
        recognizedCodes.add(code);
      }
    }
  }

  const seen = new Set<string>();
  const matchedCodes: string[] = [];
  const unmatchedCodes: string[] = [];

  for (const rawCode of plannedCourseCodes) {
    const clean = normalizeCode(rawCode);
    if (!clean || seen.has(clean) || normalizedCompleted.has(clean)) continue;
    seen.add(clean);

    if (recognizedCodes.has(clean)) {
      matchedCodes.push(clean);
    } else {
      unmatchedCodes.push(clean);
    }
  }

  return { matchedCodes, unmatchedCodes };
}
