"""Version lookup for the pinned Spatial UI distribution."""


class PackageNotFoundError(ModuleNotFoundError):
    def __str__(self):
        return 'No package metadata was found for ' + str(self.args[0])


def version(distribution_name):
    if type(distribution_name) is not str:
        raise TypeError('distribution name must be a string')
    if not distribution_name:
        raise ValueError('A distribution name is required.')
    letters = 'abcdefghijklmnopqrstuvwxyz'
    capitals = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    normalized = ''
    for char in distribution_name:
        if char in '-_.':
            if normalized[-1:] != '-':
                normalized += '-'
        elif char in capitals:
            for index in range(len(capitals)):
                if capitals[index] == char:
                    normalized += letters[index]
                    break
        else:
            normalized += char
    if normalized == 'spatial-ui':
        return '0.2.1'
    raise PackageNotFoundError(distribution_name)
