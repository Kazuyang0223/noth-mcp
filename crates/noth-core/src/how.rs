/// Written into every saved file as `howToFollow`, so an AI reading only the file knows what to do.
pub const HOW_TO_FOLLOW: &str = "This is a NOTH workflow: instructions for an AI. Follow the signal flow. \
Start at nodes of kind \"run\". Edges go from [node, outPort] to [node, inPort]. \
\"task\": when a signal reaches it, do the work in \"do\" (its title summarises it). When finished, send a \
signal on: every output if mode is \"all\" (default); with mode \"match\", only the outputs whose \"when\" \
list matches your result. An output's \"value\" is what it sends (otherwise pass on what you received). \
A task whose \"enable\" input was turned OFF is skipped. Its \"done\" output sends ON when it finishes. \
\"decision\": route the received value by \"rules\" (when -> out port, send value); no match -> the \"else\" port. \
\"and\" waits until every input has arrived; \"or\" continues on any input. \
not/xor/nor/nand/xnor are logic on ON/OFF signals. \"pulse\" turns any value into one ON. \
\"memory\" flips between ON and OFF on each ON it receives and holds it. \"stop\" ends the workflow. \
Values match ignoring case; ON = true, OFF = false. Loops are allowed. \
\"pos\", \"color\" and \"via\" are only for display; ignore them.";
