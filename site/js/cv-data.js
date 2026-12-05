// Consolidated from Narinder-Resume-SDE.pdf (latest employment dates) and Narinder_CV.pdf.
export const CV = {
  name: 'Narinder Pal Singh',
  title: 'Software Engineer · Graphics & Simulation',
  phone: '+91 9417614705',
  summary: 'Software engineer and technical artist with experience spanning real-time graphics, robotics, simulation, developer tools, games and AR/VR. I design rendering systems and interactive applications, take features from product requirements through implementation, and optimise performance-critical workflows. My work combines low-level graphics programming with practical experience in 3D production, research collaboration and mentoring.',
  experience: [
    {
      role: 'Independent Software Engineer', org: 'RobotLens', location: 'Remote', dates: 'Jun 2026 – Present',
      context: 'A native, local-first ROS 2 workspace for visualising, simulating and debugging robot systems.',
      points: [
        'Building RobotLens end to end in C++ and Vulkan: node topology, a 3D world for URDF, TF, point clouds, laser scans and occupancy grids, and PBR rendering.',
        'Developing virtual sensors that publish to ROS topics, Nav2, MoveIt and Gazebo integration, and GPU batched physics.',
        'Created LensBot, an AI debugging agent with a built-in MCP server, alongside 12 evidence-based health diagnostics and a bag timeline with plotting.',
      ],
    },
    {
      role: 'SDE II Graphics', org: 'Snaptrude', location: 'Remote', dates: 'Dec 2023 – Jun 2026',
      context: 'Browser-based BIM, parametric modelling and real-time collaboration.',
      points: [
        'Architected BIM visualisation infrastructure, including the WebGPU rendering pipeline, a multi-cut-plane rendering proof of concept, layers and multi-building scenes, using React, Babylon.js, WebGL and WebGPU.',
        'Designed a GPU-accelerated outline-selection system to replace bounding-box selection, improving the visual clarity and precision of object selection.',
        'Delivered a Depth Picker that lets users cycle through overlapping objects, making densely layered BIM models easier to navigate and edit.',
        'Built a parametric geometry-duplication system with constraint-driven spacing, preserving gaps and geometric relationships as source objects change.',
        'Implemented Groups for collective manipulation of model elements, and refactored the labels, materials and copy-tool subsystems into a more maintainable architecture.',
      ],
    },
    {
      role: 'Graphics Engineer', org: 'PixCap', location: 'Remote', dates: 'Nov 2022 – Nov 2023',
      context: 'A browser-based 3D design tool for visual content creation.',
      points: [
        'Led development of 2D Mode for the Mix & Match editor, allowing users to compose and manipulate 3D elements through a familiar canvas-based workflow.',
        'Built reusable editing infrastructure, including a fused three-axis and bounding-box gizmo, drag-and-drop interactions, spatial alignment and surface-aware asset placement.',
        'Added camera preview, text-editing workflows, material presets, glow effects and improved selection methods in the advanced editor.',
        'Iterated on features and maintained both the Mix & Match and advanced editors.',
      ],
    },
    {
      role: 'Senior 3D Developer', org: 'Immersive & Interactive Technologies Lab, Chitkara University', location: 'Rajpura, Punjab', dates: 'Aug 2017 – Oct 2022',
      context: 'Interactive systems for education, research and industrial training.',
      points: [
        'Led the design and development of more than 35 applications across AR/VR, simulations, serious games and real-time visualisation.',
        'Integrated graphics with human-computer interfaces, brain-computer interfaces and neurorobotics to turn multidisciplinary research into interactive experiences.',
        'Developed VR driving-test simulations and contributed to shooting-training systems with custom hardware controllers in collaboration with domain experts.',
        'Developed educational AR applications, coached the 6DOF startup, and mentored developers and interns on implementation and production workflows.',
      ],
    },
    {
      role: '3D Developer & Technical Artist', org: 'Freelance', location: 'Worldwide', dates: 'Sep 2013 – Aug 2017',
      context: 'Independent engineering and technical-art contracts.',
      points: [
        'Developed features and fixed bugs in the Ornatrix hair plugin for Maya, 3ds Max and Cinema 4D for Ephere.',
        'Built games, educational applications and interactive modules for clients including Niku Games, Eco Games, Shezar Web Technologies, GC Learning Services and eye CU Optometrist.',
        'Developed M.A.R.T.A., an educational Android AR application, and guided asset creation for performance.',
        'Created product visualisations, instructional designs, medical animation and game environments for clients in India and overseas.',
      ],
    },
    {
      role: '3D Technical Artist & Developer', org: 'VirtualSoft Technologies', location: 'Chandigarh', dates: 'Sep 2009 – Sep 2013',
      context: 'Animation production, technical art and teaching.',
      points: [
        'Worked across modelling, UV unwrapping, texturing, rigging, lighting, rendering, and fluid and dynamics simulations for animated productions.',
        'Developed technical-art and programming skills through production work and taught animation-pipeline techniques.',
      ],
    },
  ],
  highlights: [
    { id: 'robotlens', points: [
      'Architected a desktop robotics workspace that brings visualisation, simulation, debugging, diagnostics and ROS tooling into a single application.',
      'Developed a Vulkan renderer for robot models, TF trees, point clouds, laser scans, occupancy grids and PBR scenes, with virtual sensors and cameras that publish to ROS topics.',
      'Built workspace tools for ROS bag recording and timeline replay, topic plotting, hierarchy and relationship exploration, property inspection and debugging.',
    ] },
    { id: 'splatshop', points: [
      'Built a WebGPU Gaussian-splat renderer with EWA projection, GPU radix depth sorting and tile-based rendering.',
      'Implemented hierarchical LOD streaming with chunked spatial partitioning and on-demand loading for large scenes.',
      'Developed compute-based picking and an editing framework with point, marquee, lasso, transform and paint tools.',
    ] },
    { id: 'webray', points: [
      'Built a GPU compute-based ray tracer with an SAH BVH, physically based shading, reflections, refraction, soft shadows, ambient occlusion and progressive path tracing.',
      'Implemented temporal accumulation, TAA, checkerboard rendering and FSR upscaling to explore image-quality and performance trade-offs.',
      'Designed configurable material, lighting, rendering-quality and debugging workflows for experimentation.',
    ] },
    { id: 'zeecoengine', points: [
      'Developed an open-source C++ rendering engine for graphics research and rapid prototyping in scientific visualisation, geometry, simulation and games.',
      'Implemented scene management, materials, dynamic lighting, model import, physics, collision detection, ray casting and debugging tools.',
      'Integrated OpenGL, Bullet Physics, Assimp and ImGui into reusable infrastructure for interactive graphics applications.',
    ] },
    { id: 'deepraster', points: [
      'Developed an interactive graphics-learning platform built around live, editable browser demonstrations.',
      'Built a reusable rendering framework for rasterisation, lighting, shadows, post-processing, ray tracing and GPU programming.',
      'Combined visual explanations, mathematical intuition and executable examples to teach graphics from first principles.',
    ] },
  ],
  education: [
    { degree: 'Diploma in Animation and Multimedia', institution: 'Arena Animation Academy, Chandigarh', dates: '2008 – 2009' },
    { degree: 'Bachelor of Computer Science', institution: 'Khalsa College, Amritsar', dates: '2005 – 2008', detail: 'Computer science, physics and mathematics.' },
  ],
  workshops: [
    { title: 'Disruptive Technologies: Augmented Reality and its Applications', org: 'Chitkara University · international faculty-development programme', dates: '13–17 Jul 2020', detail: 'Delivered a five-day hands-on programme using Unity and Vuforia. Participants built a 2D game and an AR application.' },
    { title: 'Augmented Reality / Virtual Reality', org: 'UIET, Kurukshetra University · AICTE ATAL Academy', dates: '25–29 May 2020', detail: 'Co-delivered a five-day online programme for faculty participants, covering the development of 2D games, AR applications and VR applications.' },
    { title: 'Augmented Reality / Virtual Reality', org: 'C-DAC, Mohali', dates: '12–13 Feb 2020', detail: 'Delivered an expert talk and hands-on sessions for doctoral and postgraduate scholars on AR/VR technologies and research applications.' },
    { title: 'Augmented Reality / Virtual Reality', org: 'UIET, Kurukshetra University · AICTE ATAL Academy', dates: '9–13 Sep 2019', detail: 'Co-delivered a five-day hands-on workshop for students and faculty, developing 2D games and AR/VR applications.' },
  ],
  mentoring: 'Mentored developers and interns at IITL, coached the 6DOF startup through development, and guided two students on the stereoscopic animated short Lace. I also teach computer graphics through DeepRaster’s interactive demonstrations.',
};

// Detailed project history from the long CV. Highlight projects are deduplicated by the generator.
export const CV_PROJECT_IDS = [
  'zeecoengine', 'posegen', 'neuroagent', 'self-balancing', 'infoar', 'aromatic',
  'arle-control', 'arle-cro', 'vr-shooting', 'vidyutar', 'visual-physics', 'embedar',
  'ar-kmap', 'edugeo', 'learn-o-little', 'jadoo', 'vr-drive', 'arithomatics', 'ghoomar',
  'ar-music', 'brain-runner', 'covid-fighter', 'ohms-law', 'physics2d', 'mdp-grid',
  'opengl', 'marta', 'knightfury', 'wrapstudio', 'escape', 'pipe-puzzle', 'watches',
  'fluid-device', 'sales-trek', 'galveston', 'gc-learning', 'gta-proto', 'pgimer',
  'gaddira', 'ae2', 'max-plugin', 'buddha', 'hemtt', 'lace', 'rolling-ball',
  'auto-rig', 'creature-rigs', 'electronic-ball', 'aircraft', 'pig-dance', 'cg-art',
  'cico', 'saggers', 'counter-rotation', 'scanner', 'video-template', 'home-automation',
  'train-ad', 'arena-website', 'wikihow-instructions',
];
