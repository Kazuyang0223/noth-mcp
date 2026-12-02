/// Written into every saved file as `howToFollow`, so an AI reading only the file knows what to do.
pub const HOW_TO_FOLLOW: &str = "This is a NOTH workflow: instructions for an AI. Follow the signal flow. \
Start at nodes of kind \"run\". Edges go from [node, outPort] to [node, inPort]. \
\"task\": when a signal reaches it, do the work in \"do\" (its title summarises it). When finished, send a \
signal on: every output if mode is \"all\" (default); with mode \"match\", only the outputs whose \"when\" \
list matches your result. An output's \"value\" is what it sends (otherwise pass on what you received). \
A task whose \"enable\" input was turned OFF is skipped. Its \"done\" output sends ON when it finishes. \
\"decision\": route the received value by \"rules\" (when -> out port); the value sent is the rule's \"send\", \
else that output's \"value\", else the value received; no match -> the \"else\" port. Like a task, a decision has \
\"enable\" (OFF = skip it) and \"done\" (sends ON after routing). \
With only signal inputs, \"and\" waits until every input has arrived and \"or\" continues on any input. \
With any ON/OFF input, and/or (like not/xor/nor/nand/xnor) are logic gates; an arriving value counts as ON \
(OFF/false/0/empty count as OFF). \"gate\" holds the latest value it received and passes it on when its \"on\" \
input gets ON. \"emit\" sends its \"value\" when it gets ON. \"pulse\" turns any value into one ON. \
\"memory\" flips between ON and OFF on each ON it receives and holds it. \"stop\" ends the workflow. \
\"output\": show (report) the value it receives to the user. \
\"llm\" (LLM node): like a task, do its \"do\" instructions with the received value yourself and send your answer on \"o1\" \
(\"llm.model\" names the local model NOTH would use; ignore it). \
\"image\" (Gen Image): produce an image from its \"do\" and the received value if you can, otherwise describe the image you would make, \
and send it on \"o1\" (\"image.*\" are NOTH's local settings; ignore them). A \"run\" node's \"files\" are inputs: read them when it starts. \
\"ai\" (Decisions AI): decide it yourself. Answer \"ai.question\" about the received value: with mode \"truefalse\" send \
the value to \"true\" if the answer is true (match each output's \"means\"), else to \"false\"; with mode \"choice\" send it to \
the one output whose \"means\" fits best (its \"name\" is the option). Pass on the value received; \"done\" sends ON after. \
Values match ignoring case; ON = true, OFF = false. Loops are allowed. \
\"frames\" are named groups (e.g. Frontend): every node listed in a frame belongs to it; follow the frame's \"note\" for those nodes. \
\"pos\", \"size\", \"color\" and \"via\" are only for display; ignore them.";
