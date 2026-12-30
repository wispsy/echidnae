from graphlib import CycleError, TopologicalSorter

graph = {'after': ['before', 'before'], 'alone': (), 'last': ['after']}
print(tuple(TopologicalSorter(graph).static_order()))
for graph in ({'first': ['second'], 'second': ['first']}, {'self': ['self']}):
    try:
        print(tuple(TopologicalSorter(graph).static_order()))
    except CycleError as error:
        print(error.args)
